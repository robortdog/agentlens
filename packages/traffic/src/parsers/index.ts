import type { LogRecord } from "../types.js";

export type LogFormat = "nginx" | "apache" | "cloudflare-json" | "vercel";
export const LOG_FORMATS: LogFormat[] = ["nginx", "apache", "cloudflare-json", "vercel"];

export interface ParseResult {
  records: LogRecord[];
  /** Lines that could not be parsed (line number + reason); parsing never throws on a bad line. */
  errors: { line: number; reason: string }[];
}

const MONTHS: Record<string, string> = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };

/** "10/Oct/2026:13:55:36 +0800" → ISO 8601 UTC. */
export function parseClfTime(s: string): string | null {
  const m = /^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/.exec(s);
  if (!m || !MONTHS[m[2]]) return null;
  const d = new Date(`${m[3]}-${MONTHS[m[2]]}-${m[1]}T${m[4]}:${m[5]}:${m[6]}${m[7]}${m[8]}:${m[9]}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const dash = (s: string | undefined) => (s == null || s === "-" || s === "" ? undefined : s);

// Combined Log Format, as written by nginx `log_format combined` and Apache `LogFormat "%h %l %u %t \"%r\" %>s %b \"%{Referer}i\" \"%{User-Agent}i\"" combined`.
const COMBINED = /^(\S+) \S+ \S+ \[([^\]]+)\] "((?:[^"\\]|\\.)*)" (\d{3}) (\d+|-)(?: "((?:[^"\\]|\\.)*)" "((?:[^"\\]|\\.)*)")?(.*)$/;
// Optional extras after the combined fields: key="value" pairs, e.g. from
//   log_format agentlens '$remote_addr - $remote_user [$time_local] "$request" $status $body_bytes_sent '
//                        '"$http_referer" "$http_user_agent" host="$host" accept_language="$http_accept_language" '
//                        'signature_agent="$http_signature_agent" signature_input="$http_signature_input" signature="$http_signature"';
const EXTRA = /([a-z0-9_-]+)="((?:[^"\\]|\\.)*)"/gi;
const unescape = (s: string) => s.replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(.)/g, "$1");

export function parseCombinedLine(line: string, n: number): LogRecord | string {
  const m = COMBINED.exec(line);
  if (!m) return "not a Combined Log Format line";
  const time = parseClfTime(m[2]);
  if (!time) return `bad timestamp "${m[2]}"`;
  const req = unescape(m[3]).split(" ");
  const rec: LogRecord = {
    time,
    ip: m[1],
    method: req.length >= 2 ? req[0] : "-",
    path: req.length >= 2 ? req[1] : req[0] || "/",
    status: Number(m[4]),
    bytes: m[5] === "-" ? undefined : Number(m[5]),
    referer: dash(m[6] != null ? unescape(m[6]) : undefined),
    userAgent: m[7] != null ? unescape(m[7]) : "",
    line: n,
  };
  if (rec.userAgent === "-") rec.userAgent = "";
  const extras = m[8]?.trim();
  if (extras) {
    const headers: Record<string, string> = {};
    for (const x of extras.matchAll(EXTRA)) {
      const key = x[1].toLowerCase().replace(/_/g, "-");
      const value = unescape(x[2]);
      if (value === "-" || value === "") continue;
      if (key === "host") rec.host = value;
      else if (key === "asn") rec.asn = Number(value) || undefined;
      else headers[key.replace(/^http-/, "")] = value;
    }
    if (Object.keys(headers).length) rec.headers = headers;
  }
  return rec;
}

function lines(text: string): string[] {
  return text.split(/\r?\n/);
}

export function parseCombined(text: string): ParseResult {
  const records: LogRecord[] = [];
  const errors: ParseResult["errors"] = [];
  lines(text).forEach((l, i) => {
    if (!l.trim() || l.startsWith("#")) return;
    const r = parseCombinedLine(l, i + 1);
    if (typeof r === "string") errors.push({ line: i + 1, reason: r });
    else records.push(r);
  });
  return { records, errors };
}

/** Cloudflare timestamps: RFC 3339 string, unix seconds, unix ms or unix ns (Logpush `timestamp_format`). */
export function parseFlexibleTime(v: unknown): string | null {
  if (typeof v === "string" && !/^\d+$/.test(v)) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  const ms = n > 1e17 ? n / 1e6 : n > 1e14 ? n / 1e3 : n > 1e11 ? n : n * 1000;
  return new Date(ms).toISOString();
}

function lowerKeys(o: unknown): Record<string, string> | undefined {
  if (!o || typeof o !== "object") return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) if (v != null) out[k.toLowerCase()] = String(v);
  return Object.keys(out).length ? out : undefined;
}

/** Reads NDJSON, or a JSON array (Vercel drains can deliver either). */
function jsonObjects(text: string, errors: ParseResult["errors"]): { obj: Record<string, unknown>; line: number }[] {
  const t = text.trim();
  if (t.startsWith("[")) {
    try {
      return (JSON.parse(t) as Record<string, unknown>[]).map((obj, i) => ({ obj, line: i + 1 }));
    } catch (e) {
      errors.push({ line: 1, reason: `invalid JSON array: ${(e as Error).message}` });
      return [];
    }
  }
  const out: { obj: Record<string, unknown>; line: number }[] = [];
  lines(text).forEach((l, i) => {
    if (!l.trim()) return;
    try {
      out.push({ obj: JSON.parse(l), line: i + 1 });
    } catch {
      errors.push({ line: i + 1, reason: "invalid JSON" });
    }
  });
  return out;
}

/**
 * Cloudflare Logpush `http_requests` dataset (NDJSON). Uses ClientIP, ClientASN, ClientRequestHost,
 * ClientRequestURI (falls back to ClientRequestPath), ClientRequestMethod, ClientRequestUserAgent,
 * ClientRequestReferer, EdgeResponseStatus, EdgeStartTimestamp and, when configured as custom fields,
 * RequestHeaders (used for Signature-Agent / Signature-Input / Signature / Accept-Language / Sec-CH-UA).
 */
export function parseCloudflare(text: string): ParseResult {
  const errors: ParseResult["errors"] = [];
  const records: LogRecord[] = [];
  for (const { obj: o, line } of jsonObjects(text, errors)) {
    const time = parseFlexibleTime(o.EdgeStartTimestamp ?? o.EdgeEndTimestamp);
    if (!time || !o.ClientIP) {
      errors.push({ line, reason: "missing EdgeStartTimestamp or ClientIP" });
      continue;
    }
    records.push({
      time,
      ip: String(o.ClientIP),
      method: String(o.ClientRequestMethod ?? "GET"),
      host: o.ClientRequestHost ? String(o.ClientRequestHost) : undefined,
      path: String(o.ClientRequestURI ?? o.ClientRequestPath ?? "/"),
      status: Number(o.EdgeResponseStatus ?? 0),
      bytes: o.EdgeResponseBytes != null ? Number(o.EdgeResponseBytes) : undefined,
      referer: dash(o.ClientRequestReferer as string | undefined),
      userAgent: String(o.ClientRequestUserAgent ?? ""),
      asn: o.ClientASN != null ? Number(o.ClientASN) : undefined,
      headers: lowerKeys(o.RequestHeaders),
      line,
    });
  }
  return { records, errors };
}

/**
 * Vercel log drain (JSON array or NDJSON). Only entries with a `proxy` object describe an incoming
 * request; build / lambda console lines without one are skipped. proxy.userAgent is an array.
 */
export function parseVercel(text: string): ParseResult {
  const errors: ParseResult["errors"] = [];
  const records: LogRecord[] = [];
  for (const { obj: o, line } of jsonObjects(text, errors)) {
    const p = o.proxy as Record<string, unknown> | undefined;
    if (!p) continue;
    const time = parseFlexibleTime(p.timestamp ?? o.timestamp);
    if (!time || !p.clientIp) {
      errors.push({ line, reason: "proxy entry without timestamp or clientIp" });
      continue;
    }
    const ua = Array.isArray(p.userAgent) ? p.userAgent.join(" ") : String(p.userAgent ?? "");
    records.push({
      time,
      ip: String(p.clientIp),
      method: String(p.method ?? "GET"),
      host: p.host ? String(p.host) : undefined,
      path: String(p.path ?? o.path ?? "/"),
      status: Number(p.statusCode ?? o.statusCode ?? 0),
      bytes: p.responseByteSize != null ? Number(p.responseByteSize) : undefined,
      referer: dash(p.referer as string | undefined),
      userAgent: ua,
      line,
    });
  }
  return { records, errors };
}

export function parseLog(text: string, format: LogFormat): ParseResult {
  switch (format) {
    case "nginx":
    case "apache":
      return parseCombined(text);
    case "cloudflare-json":
      return parseCloudflare(text);
    case "vercel":
      return parseVercel(text);
  }
}
