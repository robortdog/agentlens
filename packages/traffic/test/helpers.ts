import { defaultRegistry } from "../src/registry.js";
import type { LogRecord } from "../src/types.js";

export const reg = defaultRegistry();

/** First usable host address inside a published list (deterministic, no network). */
export function ipIn(listId: string): string {
  const cidr = reg.ipFile.lists[listId].prefixes.find((p) => !p.includes(":"))!;
  const [base, len] = cidr.split("/");
  const n = base.split(".").reduce((a, o) => a * 256 + Number(o), 0) + (Number(len) >= 31 ? 0 : 1);
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
}

export const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

export function rec(p: Partial<LogRecord> & { path?: string }): LogRecord {
  return { time: "2026-11-20T02:00:00.000Z", ip: "198.51.100.7", method: "GET", path: "/", status: 200, userAgent: CHROME, ...p };
}

/** A sequence of requests from one client, `gapS` seconds apart. */
export function seq(paths: string[], gapS: number | number[], base: Partial<LogRecord> = {}, start = Date.parse("2026-11-20T02:00:00Z")): LogRecord[] {
  let t = start;
  return paths.map((path, i) => {
    const r = rec({ ...base, path, time: new Date(t).toISOString() });
    t += (Array.isArray(gapS) ? gapS[i % gapS.length] : gapS) * 1000;
    return r;
  });
}
