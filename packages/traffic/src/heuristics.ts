/**
 * Agent-browser heuristics. An AI agent driving a real (often remote / cloud) browser looks like a
 * person in access logs. These signals raise a *probability*; none is proof on its own and every
 * decision lists its reasons. Signals combine as independent evidence: p = 1 − Π(1 − wᵢ).
 */
import type { LogRecord, Reason } from "./types.js";
import type { Registry } from "./registry.js";

export const AGENT_THRESHOLD = 0.6;
export const POSSIBLE_THRESHOLD = 0.35;

export const WEIGHTS = {
  "headless-ua": 0.6,
  "webdriver": 0.7,
  "headless-js": 0.4,
  "no-interaction": 0.25,
  "default-viewport": 0.1,
  "datacenter-ip": 0.35,
  "no-accept-language": 0.15,
  "no-client-hints": 0.15,
  "fast-pages": 0.3,
  "regular-timing": 0.2,
  "straight-to-booking": 0.15,
  "no-subresources": 0.25,
} as const;

export type HeuristicSignal = keyof typeof WEIGHTS;

/** Beacon fields sent by snippet/agentlens.js (see README). */
export interface BeaconSignals {
  wd?: boolean;
  hl?: boolean;
  /** Count of pointer / key / scroll events before the beacon. */
  ix?: number;
  vw?: number;
  vh?: number;
}

export function parseBeacon(path: string): BeaconSignals | null {
  const q = path.split("?")[1];
  if (!q) return null;
  const p = new URLSearchParams(q);
  const num = (k: string) => (p.has(k) ? Number(p.get(k)) : undefined);
  return { wd: p.get("wd") === "1", hl: p.get("hl") === "1", ix: num("ix"), vw: num("vw"), vh: num("vh") };
}

export interface SessionFeatures {
  ip: string;
  userAgent: string;
  asn?: number;
  pages: LogRecord[];
  assets: number;
  beacons: BeaconSignals[];
  /** First request headers, when the log keeps them. */
  headers?: Record<string, string>;
  /** Seconds from first page to the first booking handoff, if any. */
  secondsToHandoff?: number;
  /** Whether the log contains subresource requests at all (otherwise "no-subresources" means nothing). */
  logHasAssets: boolean;
}

const DEFAULT_VIEWPORTS = new Set(["800x600", "1280x720", "1024x768", "1920x1080"]);

export function scoreAgentBrowser(f: SessionFeatures, reg: Registry): { probability: number; reasons: Reason[] } {
  const reasons: Reason[] = [];
  const add = (signal: HeuristicSignal, detail: string) => reasons.push({ signal, detail, weight: WEIGHTS[signal] });

  if (/HeadlessChrome|Headless/i.test(f.userAgent)) add("headless-ua", "User-Agent says HeadlessChrome");
  if (f.beacons.some((b) => b.wd)) add("webdriver", "navigator.webdriver was true (snippet)");
  if (f.beacons.some((b) => b.hl)) add("headless-js", "headless browser markers in JS (snippet)");
  if (f.beacons.length && f.beacons.every((b) => b.ix === 0)) add("no-interaction", `no pointer, key or scroll events across ${f.beacons.length} page view(s) (snippet)`);
  const vp = f.beacons.find((b) => b.vw && b.vh);
  if (vp && DEFAULT_VIEWPORTS.has(`${vp.vw}x${vp.vh}`) && f.beacons.every((b) => b.ix === 0)) add("default-viewport", `viewport ${vp.vw}×${vp.vh} is a common automation default`);

  // A collector that hashes IPs can record the data-centre flag first (extra field datacenter="…").
  const cloud = reg.cloudList(f.ip) ?? f.headers?.datacenter ?? null;
  const asnName = reg.cloudAsn(f.asn);
  if (cloud || asnName) add("datacenter-ip", `client IP is in a cloud data centre (${asnName ?? cloud!.replace(/^cloud-/, "").toUpperCase()}), not a consumer ISP`);

  if (f.headers) {
    if (!f.headers["accept-language"]) add("no-accept-language", "no Accept-Language header");
    const chrome = /Chrome\/(\d+)/.exec(f.userAgent);
    if (chrome && Number(chrome[1]) >= 89 && !/Mobile|Android/.test(f.userAgent) && !f.headers["sec-ch-ua"]) add("no-client-hints", "Chrome User-Agent without Sec-CH-UA client hints");
  }

  const times = f.pages.map((p) => Date.parse(p.time)).sort((a, b) => a - b);
  if (times.length >= 3) {
    const gaps = times.slice(1).map((t, i) => (t - times[i]) / 1000);
    const sorted = [...gaps].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (median < 8) add("fast-pages", `${times.length} pages, median ${median.toFixed(1)} s between pages`);
    if (gaps.length >= 3) {
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      const sd = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length);
      if (mean > 0 && sd / mean < 0.25) add("regular-timing", `page gaps are machine-regular (CV ${(sd / mean).toFixed(2)})`);
    }
  }
  if (f.secondsToHandoff != null && f.secondsToHandoff < 60 && f.pages.length >= 2) add("straight-to-booking", `reached the booking handoff ${Math.round(f.secondsToHandoff)} s after landing`);
  if (f.logHasAssets && f.assets === 0 && f.pages.length >= 2) add("no-subresources", "browser User-Agent but no CSS / JS / image requests");

  const probability = 1 - reasons.reduce((p, r) => p * (1 - (r.weight ?? 0)), 1);
  return { probability: Math.round(probability * 100) / 100, reasons };
}
