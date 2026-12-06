import type { FetchRecord } from "./types.js";

export const SCANNER_VERSION = "0.1.0";

/** Our own crawler identity. Override with AGENTLENS_UA (e.g. to add a contact URL). */
export const SCANNER_UA =
  process.env.AGENTLENS_UA ??
  `AgentLens/${SCANNER_VERSION} (agent-readiness scanner; read-only; open source)`;

/** A desktop browser UA, used only for the browser-vs-agent access comparison. */
export const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/**
 * A UA that openly declares an AI agent acting for a user. We deliberately do NOT
 * impersonate a real vendor's agent (ChatGPT-User, Perplexity-User …); this tests whether a
 * site treats self-declared AI agents differently from browsers.
 */
export const AGENT_UA =
  `Mozilla/5.0 (compatible; AgentLens-UserAgent/${SCANNER_VERSION}; AI agent acting on behalf of a user)`;

export interface FetchOptions {
  userAgent?: string;
  accept?: string;
  timeoutMs?: number;
  maxBytes?: number;
}

/** Minimal fetcher interface so tests can inject fixtures without network. */
export type Fetcher = (url: string, opts?: FetchOptions) => Promise<FetchRecord>;

const DEFAULT_TIMEOUT = 12_000;
const DEFAULT_MAX_BYTES = 1_500_000;

export const realFetcher: Fetcher = async (url, opts = {}) => {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": opts.userAgent ?? SCANNER_UA,
        Accept: opts.accept ?? "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-SG,en;q=0.9",
      },
    });
    const body = await readCapped(res, opts.maxBytes ?? DEFAULT_MAX_BYTES);
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      headers[k.toLowerCase()] = v;
    });
    return {
      url,
      finalUrl: res.url || url,
      status: res.status,
      ok: res.ok,
      contentType: res.headers.get("content-type"),
      headers,
      body,
      elapsedMs: Date.now() - started,
    };
  } catch (err) {
    const e = err as Error & { cause?: { code?: string } };
    return {
      url,
      finalUrl: url,
      status: 0,
      ok: false,
      contentType: null,
      headers: {},
      body: "",
      elapsedMs: Date.now() - started,
      error: e.name === "AbortError" ? "timeout" : (e.cause?.code ?? e.message),
    };
  } finally {
    clearTimeout(timer);
  }
};

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
    if (total >= maxBytes) {
      await reader.cancel().catch(() => undefined);
      break;
    }
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
}

/**
 * Wraps a fetcher with politeness: a per-scan request budget and a minimum delay
 * between consecutive requests. Counts requests for the report.
 */
export function politeFetcher(inner: Fetcher, budget = 12, delayMs = 400): Fetcher & { count: () => number } {
  let n = 0;
  let last = 0;
  const f = (async (url: string, opts?: FetchOptions) => {
    if (n >= budget) {
      return {
        url,
        finalUrl: url,
        status: 0,
        ok: false,
        contentType: null,
        headers: {},
        body: "",
        elapsedMs: 0,
        error: "request budget exhausted",
      } satisfies FetchRecord;
    }
    const wait = last + delayMs - Date.now();
    if (wait > 0 && delayMs > 0) await new Promise((r) => setTimeout(r, wait));
    n++;
    last = Date.now();
    return inner(url, opts);
  }) as Fetcher & { count: () => number };
  f.count = () => n;
  return f;
}

/** Normalises user input like "example.com" into an https URL. */
export function normalizeUrl(input: string): URL {
  const trimmed = input.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const u = new URL(withScheme);
  u.hash = "";
  return u;
}

const MULTI_PART_SUFFIXES = new Set(["com", "co", "org", "net", "gov", "edu", "ac"]);

/** Rough registrable domain: example.com.sg → example.com.sg, www.example.com → example.com. */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const tld = parts[parts.length - 1];
  const sld = parts[parts.length - 2];
  if (tld.length === 2 && MULTI_PART_SUFFIXES.has(sld)) return parts.slice(-3).join(".");
  return parts.slice(-2).join(".");
}
