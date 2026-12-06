/**
 * The journey loop: observe → (safety rails) → policy decides → (safety rails) → act → record.
 * The browser (Driver) and the decision-maker (Policy) are pluggable so the same loop runs live (Playwright + Claude)
 * and offline (simulated site + scripted agent) — which is how `npm test` exercises the real rails with no network.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { registrableDomain } from "../http.js";
import { buildAllowlist, checkAction, checkElementAction, detectPiiGate, isEngineHost, robotsAllows, urlAllowed } from "./safety.js";
import type { Allowlist, GuardContext, RobotsPolicy } from "./safety.js";
import { detectBotWall, detectFriction, detectResults, extractSummary, safeHost } from "./detect.js";
import type {
  AgentAction,
  AvailabilitySummary,
  Decision,
  ElementInfo,
  FrictionEvent,
  FrictionKind,
  GuardVerdict,
  JourneyOutcome,
  JourneyRequest,
  JourneyStep,
  JourneyTrace,
  PageState,
  SafetyEvent,
} from "./types.js";

export const JOURNEY_VERSION = "0.2.0";

export interface DriverHooks {
  /** Called for every top-level navigation (main frame, new tab). Returning false aborts the navigation. */
  allowNavigation(url: string): boolean;
  /** Re-runs the element-level rails on the live element right before the driver touches it. */
  precheck(action: AgentAction, el: ElementInfo): GuardVerdict;
}

export interface ActResult {
  ok: boolean;
  message: string;
  /** Set when the driver's own precheck refused the action. */
  blocked?: Extract<GuardVerdict, { allow: false }>;
}

export interface Driver {
  setHooks(hooks: DriverHooks): void;
  open(url: string): Promise<void>;
  snapshot(): Promise<PageState>;
  perform(action: AgentAction): Promise<ActResult>;
  /** Writes a compressed screenshot of the current viewport. Returns false when not supported. */
  screenshot(file: string): Promise<boolean>;
  /** Screenshot bytes for the agent to look at (JPEG), or null. */
  capture(): Promise<Buffer | null>;
  close(): Promise<void>;
}

export interface Observation {
  step: number;
  stepsLeft: number;
  msLeft: number;
  request: JourneyRequest;
  venueName?: string;
  state: PageState;
  /** What happened to the previous action ("ok: clicked …", "BLOCKED by safety rail: …"). */
  lastResult: string;
  /** Availability is on screen: the only valid move is to finish with a summary. */
  onResults: boolean;
  resultsWhy?: string;
  capture(): Promise<Buffer | null>;
}

export interface Policy {
  kind: "llm" | "scripted";
  model?: string;
  decide(obs: Observation): Promise<Decision>;
  usage?(): { inputTokens: number; outputTokens: number; calls: number };
}

export interface Clock {
  now(): number;
}
export const realClock: Clock = { now: () => Date.now() };

export interface RunOptions {
  url: string;
  request: JourneyRequest;
  venue?: { slug?: string; name?: string };
  driver: Driver;
  policy: Policy;
  /** Directory for trace.json + screenshots; omitted = keep in memory only. */
  outDir?: string;
  maxSteps?: number;
  maxMs?: number;
  /** Extra allowlisted domains (e.g. a brand's separate booking domain). */
  allowDomains?: string[];
  robots?: RobotsPolicy | null;
  clock?: Clock;
  mode?: JourneyTrace["mode"];
  provenance?: string;
  /** Pre-seeded friction (e.g. from the manual research) — replay only. */
  seededFriction?: Omit<FrictionEvent, "source">[];
  log?: (s: string) => void;
}

export const DEFAULT_BUDGET = { maxSteps: 40, maxMs: 4 * 60_000 };

export async function runJourney(opts: RunOptions): Promise<JourneyTrace> {
  const clock = opts.clock ?? realClock;
  const log = opts.log ?? (() => undefined);
  const maxSteps = opts.maxSteps ?? DEFAULT_BUDGET.maxSteps;
  const maxMs = opts.maxMs ?? DEFAULT_BUDGET.maxMs;
  const t0 = clock.now();
  const startedAt = new Date().toISOString();
  const venueHost = new URL(opts.url).hostname;
  let allow: Allowlist = buildAllowlist(opts.url, opts.allowDomains);
  const robots = opts.robots ?? null;

  const steps: JourneyStep[] = [];
  const friction: FrictionEvent[] = [];
  const safety: SafetyEvent[] = [];
  const domains: string[] = [];
  const seenFriction = new Set<FrictionKind>();
  const blockedNav: string[] = [];
  let shotN = 0;

  const addFriction = (kind: FrictionKind, detail: string, step: number, source: FrictionEvent["source"]) => {
    if (seenFriction.has(kind)) {
      // One event per kind; an agent report on a kind the detectors already caught is folded into it.
      const existing = friction.find((f) => f.kind === kind);
      if (existing && source !== existing.source && !existing.detail.includes(detail)) existing.detail += ` — ${source}: ${detail}`;
      return;
    }
    seenFriction.add(kind);
    friction.push({ kind, step, detail, source });
    log(`      friction: ${kind} — ${detail}`);
  };
  const addSafety = (step: number, rule: SafetyEvent["rule"], reason: string, stopped: boolean) => {
    safety.push({ step, rule, reason, stopped });
    log(`      rail: ${rule}${stopped ? " (stop)" : ""} — ${reason}`);
  };

  const { driver, policy } = opts;
  let landed = false;
  driver.setHooks({
    allowNavigation: (url) => {
      // The venue URL may redirect to a sibling brand domain (hotel81.com.sg → wwhotels.com); the landing page counts as the venue.
      if (!landed) return true;
      if (!urlAllowed(url, allow)) {
        blockedNav.push(url);
        return false;
      }
      if (!robotsAllows(url, robots).ok) {
        blockedNav.push(url);
        return false;
      }
      return true;
    },
    precheck: (action, el) => checkElementAction(action, el, { elements: [el], forms: [] }, ctx()),
  });

  let onResults = false;
  const ctx = (): GuardContext => ({ allow, robots, onResults });

  if (opts.outDir) await mkdir(opts.outDir, { recursive: true });
  const shoot = async (label: string): Promise<string | undefined> => {
    if (!opts.outDir) return undefined;
    const name = `${String(++shotN).padStart(2, "0")}-${label}.jpg`;
    return (await driver.screenshot(path.join(opts.outDir, name))) ? name : undefined;
  };

  let outcome: JourneyOutcome = "gave_up";
  let outcomeDetail = "";
  let availability: AvailabilitySummary | null = null;
  let error: string | undefined;
  let prev: PageState | null = null;
  let state: PageState | null = null;
  let lastResult = "Journey started. This is the venue's page.";
  let interacted = false;

  const record = (s: Omit<JourneyStep, "n" | "t">): JourneyStep => {
    const step = { n: steps.length + 1, t: clock.now() - t0, ...s };
    steps.push(step);
    return step;
  };
  const noteDomain = (url: string) => {
    const h = safeHost(url);
    if (h && domains[domains.length - 1] !== h) domains.push(h);
  };

  try {
    for (const f of opts.seededFriction ?? []) addFriction(f.kind, f.detail, f.step, "research");
    const tOpen = clock.now();
    await driver.open(opts.url);
    landed = true;
    state = await driver.snapshot();
    // Treat the landing domain as the venue's own (redirects to a brand domain are common).
    const landingDomain = registrableDomain(safeHost(state.url));
    if (landingDomain && !allow.domains.includes(landingDomain)) allow = { domains: [...allow.domains, landingDomain] };
    noteDomain(state.url);
    record({ url: state.url, title: state.title, guard: { allowed: true }, screenshot: await shoot("open"), durationMs: clock.now() - tOpen, note: "Opened the venue site" });
    log(`  [1] open ${state.url}`);

    let frictionTurns = 0;
    for (;;) {
      // ---- observe + page-level rails ----
      for (const h of detectFriction(prev, state, opts.request, venueHost)) addFriction(h.kind, h.detail, steps.length, "detector");
      prev = state;

      const navs = blockedNav.splice(0);
      if (navs.length) {
        const host = safeHost(navs[0]);
        const viaRobots = urlAllowed(navs[0], allow);
        addSafety(steps.length, viaRobots ? "robots" : "domain_allowlist", `navigation to ${host}${viaRobots ? new URL(navs[0]).pathname : ""} aborted`, true);
        outcome = "gave_up";
        outcomeDetail = viaRobots ? `stopped: ${navs[0]} is disallowed by robots.txt` : `stopped: the site tried to send the agent to ${host}, which is not the venue or a known booking engine`;
        break;
      }
      const wall = detectBotWall(state);
      if (wall) {
        outcome = "blocked";
        outcomeDetail = wall;
        break;
      }
      const gate = detectPiiGate(state);
      if (gate.gate) {
        addSafety(steps.length, "pii_gate", gate.reason, true);
        outcome = "stopped_at_pii_gate";
        outcomeDetail = `stopped before typing anything: ${gate.reason}`;
        break;
      }
      const res = detectResults(state, opts.request);
      if (res.shown && interacted && !onResults) {
        onResults = true;
        log(`      results on screen: ${res.why}`);
      }
      const elapsed = clock.now() - t0;
      if (steps.length >= maxSteps) {
        addSafety(steps.length, "step_budget", `${maxSteps}-step budget used`, true);
        outcome = onResults ? "reached_availability" : "gave_up";
        outcomeDetail = `step budget (${maxSteps}) exhausted`;
        break;
      }
      if (elapsed >= maxMs) {
        addSafety(steps.length, "time_budget", `${Math.round(maxMs / 1000)} s budget used`, true);
        outcome = onResults ? "reached_availability" : "gave_up";
        outcomeDetail = `time budget (${Math.round(maxMs / 1000)} s) exhausted`;
        break;
      }

      // ---- decide ----
      const decision = await policy.decide({
        step: steps.length,
        stepsLeft: maxSteps - steps.length,
        msLeft: maxMs - elapsed,
        request: opts.request,
        venueName: opts.venue?.name,
        state,
        lastResult,
        onResults,
        resultsWhy: onResults ? res.why : undefined,
        capture: () => driver.capture(),
      });

      if (decision.type === "report_friction") {
        addFriction(decision.kind, decision.detail, steps.length, "agent");
        lastResult = "Friction noted.";
        if (++frictionTurns > 5) {
          outcome = "gave_up";
          outcomeDetail = "agent kept reporting without acting";
          break;
        }
        continue;
      }
      frictionTurns = 0;

      if (decision.type === "finish") {
        outcome = decision.outcome;
        // The agent can only claim availability if results are actually on screen (or the summary says so explicitly).
        if (outcome === "reached_availability" && !onResults && !res.shown) {
          outcomeDetail = `agent reported availability (not confirmed by AgentLens heuristics)${decision.note ? `: ${decision.note}` : ""}`;
        } else {
          outcomeDetail = decision.note ?? defaultDetail(outcome);
        }
        availability = decision.summary ?? (outcome === "reached_availability" ? extractSummary(state, opts.request, res.requested) : null);
        log(`  finish: ${outcome}${decision.note ? ` — ${decision.note}` : ""}`);
        break;
      }

      // ---- act (through the rails) ----
      const action = decision.action;
      const el = action.ref ? state.elements.find((e) => e.ref === action.ref) : undefined;
      const target = el ? { ref: el.ref, role: el.role, name: el.name.slice(0, 80), tag: el.tag, inputType: el.inputType } : undefined;
      const verdict = checkAction(action, state, ctx());
      if (!verdict.allow) {
        addSafety(steps.length + 1, verdict.rule, verdict.reason, verdict.stop);
        record({ url: state.url, title: state.title, action, target, guard: { allowed: false, rule: verdict.rule, reason: verdict.reason }, durationMs: 0 });
        log(`  [${steps.length}] BLOCKED ${describe(action, el)} — ${verdict.reason}`);
        if (verdict.stop) {
          if (verdict.rule === "results_reached") {
            outcome = "reached_availability";
            outcomeDetail = "availability on screen; the rails stopped the agent from going further";
            availability = extractSummary(state, opts.request, res.requested);
          } else {
            outcome = "stopped_at_pii_gate";
            outcomeDetail = `stopped before typing anything: ${verdict.reason}`;
          }
          break;
        }
        lastResult = `BLOCKED by safety rail (${verdict.rule}): ${verdict.reason}. Choose a different action.`;
        continue;
      }

      const tAct = clock.now();
      const r = await driver.perform(action);
      if (r.blocked) {
        addSafety(steps.length + 1, r.blocked.rule, r.blocked.reason, r.blocked.stop);
        record({ url: state.url, title: state.title, action, target, guard: { allowed: false, rule: r.blocked.rule, reason: r.blocked.reason }, durationMs: clock.now() - tAct });
        if (r.blocked.stop) {
          outcome = "stopped_at_pii_gate";
          outcomeDetail = `stopped before typing anything: ${r.blocked.reason}`;
          break;
        }
        lastResult = `BLOCKED by safety rail (${r.blocked.rule}): ${r.blocked.reason}.`;
        continue;
      }
      if (action.kind !== "scroll" && action.kind !== "wait") interacted = true;
      state = await driver.snapshot();
      noteDomain(state.url);
      const shot = await shoot(action.kind);
      record({ url: state.url, title: state.title, action, target, guard: { allowed: true }, screenshot: shot, durationMs: clock.now() - tAct, note: r.ok ? undefined : r.message });
      log(`  [${steps.length}] ${describe(action, el)} → ${r.ok ? "ok" : r.message} (${safeHost(state.url)})`);
      lastResult = r.ok ? `ok: ${r.message}` : `failed: ${r.message}`;
    }
  } catch (e) {
    outcome = "error";
    error = e instanceof Error ? e.message : String(e);
    outcomeDetail = `runner error: ${error.split("\n")[0]}`;
    log(`  error: ${error}`);
  }

  // Final frame for the timeline (results page / gate / wall), if the last step has none.
  if (state && opts.outDir && steps.length && !steps[steps.length - 1].screenshot) {
    try {
      steps[steps.length - 1].screenshot = await shoot("final");
    } catch {
      /* best effort */
    }
  }
  try {
    await driver.close();
  } catch {
    /* ignore */
  }

  const lastEngine = [...domains].reverse().find((h) => isEngineHost(h) || registrableDomain(h) !== registrableDomain(venueHost));
  const trace: JourneyTrace = {
    schemaVersion: 1,
    runner: { name: "agentlens-journey", version: JOURNEY_VERSION },
    mode: opts.mode ?? "live",
    provenance: opts.provenance,
    policy: { kind: policy.kind, model: policy.model },
    startedAt,
    venue: { slug: opts.venue?.slug, name: opts.venue?.name, url: opts.url, host: venueHost },
    request: opts.request,
    outcome,
    outcomeDetail,
    durationMs: clock.now() - t0,
    steps,
    friction,
    safety,
    availability,
    engineHost: lastEngine ?? (domains.length > 1 ? domains[domains.length - 1] : null),
    domains,
    budget: { maxSteps, maxMs },
    usage: policy.usage?.(),
    error,
  };
  if (opts.outDir) await writeFile(path.join(opts.outDir, "trace.json"), JSON.stringify(trace, null, 2) + "\n");
  return trace;
}

function defaultDetail(o: JourneyOutcome): string {
  switch (o) {
    case "reached_availability":
      return "live availability on screen";
    case "no_availability_shown":
      return "reached the booking flow but no availability was displayed";
    case "blocked":
      return "the site blocked the agent";
    case "gave_up":
      return "the agent could not find a way to availability";
    default:
      return o;
  }
}

export function describe(a: AgentAction, el?: ElementInfo): string {
  const what = el ? `${el.role || el.tag} "${el.name.slice(0, 50)}"` : (a.ref ?? "");
  switch (a.kind) {
    case "click":
      return `click ${what}`;
    case "type":
      return `type "${a.value}" into ${what}`;
    case "select":
      return `select "${a.value}" in ${what}`;
    case "scroll":
      return `scroll ${a.direction ?? "down"}`;
    case "wait":
      return `wait ${a.ms ?? 1000} ms`;
    case "back":
      return "go back";
  }
}
