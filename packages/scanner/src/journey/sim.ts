/**
 * Offline mode: a simulated site (a small state machine of pages) and a scripted agent. Used by `npm test`, by the
 * demo (`agentlens journey --replay <slug>`), and to rebuild the published journeys from the round-2 research when no
 * API key is available. The real runner and the real safety rails run unchanged on top of it.
 */

import { readFile } from "node:fs/promises";
import type { ActResult, Clock, Driver, DriverHooks, Observation, Policy } from "./runner.js";
import type { AgentAction, AvailabilitySummary, Decision, ElementInfo, FormInfo, FrictionKind, JourneyOutcome, JourneyRequest, PageState } from "./types.js";

export interface SimElement extends Omit<ElementInfo, "hints"> {
  hints?: string[];
  /** Clicking goes to this page id. */
  to?: string;
  /** Clicking opens `to` in a new tab. */
  opensTab?: boolean;
}

export interface SimPage {
  url: string;
  title: string;
  text: string;
  elements: SimElement[];
  forms?: FormInfo[];
  frames?: string[];
  /** Simulated time spent loading this page / handling the action that led here (ms). */
  latencyMs?: number;
  serverTextChars?: number;
  /** Short caption drawn on the wireframe screenshot. */
  caption?: string;
}

export interface SimSite {
  start: string;
  pages: Record<string, SimPage>;
}

export interface ScriptStep {
  /** Match an element by its accessible name (case-insensitive substring) … */
  name?: string;
  /** … or by ref. */
  ref?: string;
  kind?: AgentAction["kind"];
  value?: string;
  /** wait duration (ms) */
  ms?: number;
  reason?: string;
  /** Simulated think-time before this step (ms), so replayed timings match what was observed. */
  thinkMs?: number;
  friction?: { kind: FrictionKind; detail: string };
  finish?: { outcome: Exclude<JourneyOutcome, "error" | "stopped_at_pii_gate">; summary?: AvailabilitySummary; note?: string };
}

export interface Scenario {
  slug: string;
  name: string;
  url: string;
  request: JourneyRequest;
  provenance: string;
  observed?: { agent: string; durationSec?: number; date: string };
  /** Observed in the manual study but not reproducible by the simulation (kept as "research" friction). */
  seededFriction?: { kind: FrictionKind; detail: string; step: number }[];
  allowDomains?: string[];
  robotsTxt?: string;
  site: SimSite;
  script: ScriptStep[];
}

export async function loadScenario(file: string): Promise<Scenario> {
  return JSON.parse(await readFile(file, "utf8")) as Scenario;
}

/** A virtual clock: simulated latency and think-time advance it, so replays are deterministic. */
export class VirtualClock implements Clock {
  t = 0;
  now(): number {
    return this.t;
  }
  advance(ms: number): void {
    this.t += Math.max(0, ms);
  }
}

export type WireframeRenderer = (page: PageState, caption: string | undefined, file: string) => Promise<boolean>;

export class SimDriver implements Driver {
  private hooks: DriverHooks = { allowNavigation: () => true, precheck: () => ({ allow: true }) };
  private current: string;
  private tabs = 1;
  private values = new Map<string, string>();
  private history: string[] = [];

  constructor(
    private site: SimSite,
    private clock: VirtualClock,
    private render?: WireframeRenderer,
  ) {
    this.current = site.start;
  }

  setHooks(h: DriverHooks): void {
    this.hooks = h;
  }

  private page(id = this.current): SimPage {
    const p = this.site.pages[id];
    if (!p) throw new Error(`simulated site has no page "${id}"`);
    return p;
  }

  private go(id: string): boolean {
    const p = this.page(id);
    if (!this.hooks.allowNavigation(p.url)) return false;
    this.history.push(this.current);
    this.current = id;
    this.clock.advance(p.latencyMs ?? 1500);
    return true;
  }

  async open(_url: string): Promise<void> {
    const p = this.page();
    this.hooks.allowNavigation(p.url);
    this.clock.advance(p.latencyMs ?? 2000);
  }

  async snapshot(): Promise<PageState> {
    const p = this.page();
    return {
      url: p.url,
      title: p.title,
      text: p.text,
      elements: p.elements.map((e) => ({ ...e, hints: e.hints ?? [], value: this.values.get(`${this.current}:${e.ref}`) ?? e.value })),
      forms: p.forms ?? [],
      frames: p.frames ?? [],
      tabs: this.tabs,
      serverTextChars: p.serverTextChars,
    };
  }

  async perform(action: AgentAction): Promise<ActResult> {
    if (action.kind === "wait") {
      this.clock.advance(Math.min(action.ms ?? 1000, 10_000));
      return { ok: true, message: "waited" };
    }
    if (action.kind === "scroll") {
      this.clock.advance(300);
      return { ok: true, message: `scrolled ${action.direction ?? "down"}` };
    }
    if (action.kind === "back") {
      const prev = this.history.pop();
      if (!prev) return { ok: false, message: "no previous page" };
      this.current = prev;
      this.clock.advance(800);
      return { ok: true, message: "went back" };
    }
    const el = this.page().elements.find((e) => e.ref === action.ref);
    if (!el) return { ok: false, message: `no element ${action.ref}` };
    const verdict = this.hooks.precheck(action, { ...el, hints: el.hints ?? [] });
    if (!verdict.allow) return { ok: false, message: verdict.reason, blocked: verdict };
    this.clock.advance(400);
    if (action.kind === "type" || action.kind === "select") {
      this.values.set(`${this.current}:${el.ref}`, action.value ?? "");
      if (el.to) this.go(el.to);
      return { ok: true, message: `${action.kind === "type" ? "typed" : "selected"} "${action.value}"` };
    }
    if (el.to) {
      if (el.opensTab) this.tabs++;
      if (!this.go(el.to)) return { ok: false, message: "navigation aborted by the allowlist" };
      return { ok: true, message: `clicked "${el.name}"` };
    }
    return { ok: true, message: `clicked "${el.name}" (nothing changed)` };
  }

  async screenshot(file: string): Promise<boolean> {
    if (!this.render) return false;
    return this.render(await this.snapshot(), this.page().caption, file);
  }

  async capture(): Promise<Buffer | null> {
    return null;
  }

  async close(): Promise<void> {}
}

/** Replays a fixed list of steps, matching elements by name so scripts stay readable. */
export class ScriptedPolicy implements Policy {
  kind = "scripted" as const;
  private i = 0;
  constructor(
    private script: ScriptStep[],
    private clock?: VirtualClock,
  ) {}

  async decide(obs: Observation): Promise<Decision> {
    // A real agent stops when results are on screen; so does the script if it has a finish step queued.
    const step = this.script[this.i++];
    if (!step) return { type: "finish", outcome: "gave_up", note: "script ended" };
    if (step.thinkMs) this.clock?.advance(step.thinkMs);
    if (step.friction) return { type: "report_friction", kind: step.friction.kind, detail: step.friction.detail };
    if (step.finish) return { type: "finish", outcome: step.finish.outcome, summary: step.finish.summary, note: step.finish.note };
    const kind = step.kind ?? "click";
    let ref = step.ref;
    if (!ref && step.name) {
      const needle = step.name.toLowerCase();
      ref = obs.state.elements.find((e) => e.name.toLowerCase() === needle)?.ref ?? obs.state.elements.find((e) => e.name.toLowerCase().includes(needle))?.ref;
      if (!ref) throw new Error(`script step ${this.i}: no element named "${step.name}" on ${obs.state.url}`);
    }
    return { type: "act", action: { kind, ref, value: step.value, ms: step.ms, reason: step.reason } };
  }
}
