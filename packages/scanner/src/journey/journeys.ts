/** Entry points: one live journey, one replay, a batch over the venue CSV, and the journeys index. */

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { realFetcher, SCANNER_UA, normalizeUrl } from "../http.js";
import { parseCsv, toVenues } from "../batch.js";
import type { VenueRow } from "../batch.js";
import { runJourney } from "./runner.js";
import type { RunOptions } from "./runner.js";
import { LlmPolicy } from "./agent.js";
import { PlaywrightDriver } from "./browser.js";
import { ScriptedPolicy, SimDriver, VirtualClock, loadScenario } from "./sim.js";
import type { Scenario, WireframeRenderer } from "./sim.js";
import type { JourneyIndexEntry, JourneyRequest, JourneyTrace } from "./types.js";
import type { VenueType } from "../types.js";

/** The requests used in the round-2 research, reused as batch defaults so results are comparable. */
export const DEFAULT_REQUESTS: Record<VenueType, JourneyRequest> = {
  hotel: { type: "hotel", date: "2026-12-20", checkout: "2026-12-22", party: 2 },
  restaurant: { type: "restaurant", date: "2026-12-19", time: "19:30", party: 2 },
};

export function parseRequest(type: VenueType, date?: string, party?: string, opts: { checkout?: string; time?: string } = {}): JourneyRequest {
  const base = DEFAULT_REQUESTS[type];
  const req: JourneyRequest = { ...base };
  if (date) {
    // "2026-12-20..2026-12-22" or "2026-12-20:2026-12-22" for hotels.
    const [d1, d2] = date.split(/\.\.|:(?=\d{4})|\s+to\s+/);
    req.date = d1;
    if (type === "hotel") req.checkout = d2 ?? opts.checkout ?? addDays(d1, 1);
  }
  if (opts.checkout) req.checkout = opts.checkout;
  if (opts.time) req.time = opts.time;
  if (party) req.party = Math.max(1, Math.min(20, Number.parseInt(party, 10) || base.party));
  if (type === "restaurant") delete req.checkout;
  else delete req.time;
  for (const d of [req.date, req.checkout].filter(Boolean) as string[]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error(`dates must be YYYY-MM-DD (got "${d}")`);
  }
  return req;
}

function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

async function fetchRobots(url: string): Promise<{ host: string; text: string | null }> {
  const u = normalizeUrl(url);
  try {
    const r = await realFetcher(`${u.origin}/robots.txt`, { userAgent: SCANNER_UA, accept: "text/plain", timeoutMs: 8000 });
    return { host: u.hostname, text: r.ok && !/<html/i.test(r.body.slice(0, 200)) ? r.body : null };
  } catch {
    return { host: u.hostname, text: null };
  }
}

export interface LiveOptions {
  model?: string;
  outDir?: string;
  maxSteps?: number;
  maxMs?: number;
  allowDomains?: string[];
  headless?: boolean;
  executablePath?: string;
  venue?: { slug?: string; name?: string };
  log?: (s: string) => void;
}

export function hasApiCredentials(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/** A live journey: Playwright + Claude, rails on. */
export async function runLiveJourney(url: string, request: JourneyRequest, opts: LiveOptions = {}): Promise<JourneyTrace> {
  const target = normalizeUrl(url).toString();
  const robots = await fetchRobots(target);
  if (opts.outDir) await clearShots(opts.outDir);
  return runJourney({
    url: target,
    request,
    venue: opts.venue,
    driver: new PlaywrightDriver({ headless: opts.headless, executablePath: opts.executablePath }),
    policy: new LlmPolicy({ model: opts.model }),
    outDir: opts.outDir,
    maxSteps: opts.maxSteps,
    maxMs: opts.maxMs,
    allowDomains: opts.allowDomains,
    robots,
    mode: "live",
    log: opts.log,
  });
}

/** Replays a scenario (simulated site + scripted agent) through the real runner and rails. No network, no key. */
export async function runReplayJourney(
  scenario: Scenario,
  opts: { outDir?: string; render?: WireframeRenderer; log?: (s: string) => void } & Pick<RunOptions, "maxSteps" | "maxMs"> = {},
): Promise<JourneyTrace> {
  const clock = new VirtualClock();
  if (opts.outDir) await clearShots(opts.outDir);
  const trace = await runJourney({
    url: scenario.url,
    request: scenario.request,
    venue: { slug: scenario.slug, name: scenario.name },
    driver: new SimDriver(scenario.site, clock, opts.render),
    policy: new ScriptedPolicy(scenario.script, clock),
    outDir: opts.outDir,
    maxSteps: opts.maxSteps,
    maxMs: opts.maxMs,
    allowDomains: scenario.allowDomains,
    robots: scenario.robotsTxt ? { host: new URL(scenario.url).hostname, text: scenario.robotsTxt } : null,
    clock,
    mode: "replay",
    provenance: scenario.provenance,
    seededFriction: scenario.seededFriction,
    log: opts.log,
  });
  // Replays are deterministic: pin the timestamp to the research date so re-running does not churn the data.
  trace.startedAt = "2026-12-05T00:00:00.000Z";
  trace.observed = scenario.observed;
  if (opts.outDir) await writeFile(path.join(opts.outDir, "trace.json"), JSON.stringify(trace, null, 2) + "\n");
  return trace;
}

async function clearShots(dir: string): Promise<void> {
  if (!existsSync(dir)) return;
  for (const f of await readdir(dir)) if (f.endsWith(".jpg") || f.endsWith(".png")) await rm(path.join(dir, f));
}

export interface BatchJourneyOptions {
  only?: string[];
  mode: "live" | "replay";
  replayDir: string;
  model?: string;
  render?: WireframeRenderer;
  maxSteps?: number;
  maxMs?: number;
  log?: (s: string) => void;
}

/** One journey per venue, sequentially (never parallel, never retried). */
export async function runJourneyBatch(csvPath: string, outDir: string, opts: BatchJourneyOptions): Promise<JourneyTrace[]> {
  const log = opts.log ?? (() => undefined);
  const venues: VenueRow[] = toVenues(parseCsv(await readFile(csvPath, "utf8"))).filter((v) => !opts.only?.length || opts.only.includes(v.slug));
  await mkdir(outDir, { recursive: true });
  const traces: JourneyTrace[] = [];
  for (const [i, v] of venues.entries()) {
    const dir = path.join(outDir, v.slug);
    if (opts.mode === "replay") {
      const file = path.join(opts.replayDir, `${v.slug}.json`);
      if (!existsSync(file)) {
        log(`[${i + 1}/${venues.length}] ${v.name} — no replay scenario, skipped`);
        continue;
      }
      log(`[${i + 1}/${venues.length}] ${v.name} — replay`);
      const t = await runReplayJourney(await loadScenario(file), { outDir: dir, render: opts.render, log, maxSteps: opts.maxSteps, maxMs: opts.maxMs });
      log(`      → ${t.outcome} in ${(t.durationMs / 1000).toFixed(0)} s, ${t.steps.length} steps`);
      traces.push(t);
    } else {
      log(`[${i + 1}/${venues.length}] ${v.name} — ${v.url}`);
      const t = await runLiveJourney(v.url, DEFAULT_REQUESTS[v.type], {
        outDir: dir,
        model: opts.model,
        maxSteps: opts.maxSteps,
        maxMs: opts.maxMs,
        venue: { slug: v.slug, name: v.name },
        log,
      });
      log(`      → ${t.outcome} in ${(t.durationMs / 1000).toFixed(0)} s, ${t.steps.length} steps — ${t.outcomeDetail}`);
      traces.push(t);
    }
  }
  await rebuildJourneyIndex(outDir);
  return traces;
}

export async function rebuildJourneyIndex(dir: string): Promise<{ count: number }> {
  const entries: JourneyIndexEntry[] = [];
  const csv = path.resolve(dir, "..", "sg-venues.csv");
  const types = new Map<string, VenueType>();
  if (existsSync(csv)) for (const v of toVenues(parseCsv(await readFile(csv, "utf8")))) types.set(v.slug, v.type);
  for (const slug of (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    const file = path.join(dir, slug, "trace.json");
    if (!existsSync(file)) continue;
    const t = JSON.parse(await readFile(file, "utf8")) as JourneyTrace;
    entries.push({
      slug,
      name: t.venue.name ?? slug,
      type: types.get(slug) ?? t.request.type,
      outcome: t.outcome,
      outcomeDetail: t.outcomeDetail,
      durationMs: t.durationMs,
      steps: t.steps.length,
      friction: Array.from(new Set(t.friction.map((f) => f.kind))),
      engineHost: t.engineHost,
      headline: t.availability?.headline ?? null,
      mode: t.mode,
      startedAt: t.startedAt,
    });
  }
  const index = { generatedAt: entries.map((e) => e.startedAt).sort().at(-1) ?? new Date().toISOString(), count: entries.length, journeys: entries };
  await writeFile(path.join(dir, "index.json"), JSON.stringify(index, null, 2) + "\n");
  return { count: entries.length };
}

export function formatTrace(t: JourneyTrace): string {
  const lines = [
    "",
    `  ${t.venue.name ?? t.venue.host} — ${t.mode === "replay" ? "REPLAY" : "LIVE"} journey (${t.policy.kind}${t.policy.model ? `, ${t.policy.model}` : ""})`,
    `  Outcome: ${t.outcome.toUpperCase()} — ${t.outcomeDetail}`,
    `  ${t.steps.length} steps · ${(t.durationMs / 1000).toFixed(1)} s · domains: ${t.domains.join(" → ")}`,
  ];
  if (t.availability) {
    lines.push(`  Availability: ${t.availability.headline} (requested: ${t.availability.requested})`);
    for (const o of t.availability.options.slice(0, 8)) lines.push(`    · ${o.label}${o.price ? ` — ${o.price}` : ""}`);
  }
  if (t.friction.length) {
    lines.push("  Friction:");
    for (const f of t.friction) lines.push(`    ! ${f.kind} (step ${f.step}, ${f.source}) — ${f.detail}`);
  }
  if (t.safety.length) {
    lines.push("  Safety rails:");
    for (const s of t.safety) lines.push(`    ⛔ ${s.rule}${s.stopped ? " [stop]" : ""} (step ${s.step}) — ${s.reason}`);
  }
  if (t.usage) lines.push(`  Model usage: ${t.usage.calls} calls, ${t.usage.inputTokens} in / ${t.usage.outputTokens} out tokens`);
  if (t.provenance) lines.push(`  Provenance: ${t.provenance}`);
  return lines.join("\n") + "\n";
}
