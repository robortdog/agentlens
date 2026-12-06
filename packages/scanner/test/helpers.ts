import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Fetcher } from "../src/http.js";
import type { FetchRecord } from "../src/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export const fixture = (name: string): string => readFileSync(path.join(here, "fixtures", name), "utf8");

export function record(url: string, status: number, body = "", headers: Record<string, string> = {}): FetchRecord {
  const contentType = headers["content-type"] ?? (body.trimStart().startsWith("<") ? "text/html; charset=utf-8" : "text/plain");
  return { url, finalUrl: url, status, ok: status >= 200 && status < 300, contentType, headers, body, elapsedMs: 1 };
}

type Route = (ua: string, accept: string) => FetchRecord | { status: number; body?: string; headers?: Record<string, string | undefined> };

/** A fake fetcher: maps exact URLs to responses; unknown URLs 404. Records every call. */
export function fakeFetcher(routes: Record<string, Route>): Fetcher & { calls: { url: string; ua: string; accept: string }[] } {
  const calls: { url: string; ua: string; accept: string }[] = [];
  const f = (async (url: string, opts = {}) => {
    const ua = opts.userAgent ?? "";
    const accept = opts.accept ?? "";
    calls.push({ url, ua, accept });
    const route = routes[url];
    if (!route) return record(url, 404, "<html>not found</html>");
    const r = route(ua, accept);
    if ("finalUrl" in r) return r;
    return record(url, r.status, r.body ?? "", Object.fromEntries(Object.entries(r.headers ?? {}).filter((e): e is [string, string] => e[1] !== undefined)));
  }) as Fetcher & { calls: typeof calls };
  f.calls = calls;
  return f;
}
