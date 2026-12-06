/**
 * SYNTHETIC demo data generator. Writes a seeded, reproducible two-week log set for two fictional
 * Singapore venues — a hotel (nginx Combined Log Format + snippet beacons, SynXis engine, CSV export)
 * and a restaurant (Cloudflare Logpush JSON with ASN + request headers, SevenRooms engine, webhook
 * NDJSON) — then runs the same pipeline as the CLI and writes reports for the dashboard.
 *
 * Nothing here is real visitor data: people use RFC 5737 / RFC 3849 documentation addresses
 * (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32); bots use addresses picked from
 * the vendors' *published* ranges so IP verification can be exercised; spoofers and undeclared agent
 * browsers use published cloud ranges. Agent-browser sessions are modelled on the round-2 field test
 * (Perplexity Computer on SynXis / TableCheck ~42–45 s; Gemini Task on SevenRooms).
 *
 * Usage: npm run demo -w @agentlens/traffic   (or: npm run traffic:demo from the repo root)
 */
import { createHash, createPrivateKey, createPublicKey, sign, type KeyObject } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseBookingsCsv, parseBookingsJson } from "../attribution.js";
import { renderHtml } from "../html.js";
import { parseLog, type LogFormat } from "../parsers/index.js";
import { defaultRegistry } from "../registry.js";
import { buildReport, type TrafficReport } from "../report.js";
import type { Session } from "../types.js";
import { sessionize } from "../sessions.js";
import { mergeSite, type SiteConfig } from "../site.js";
import { jwkThumbprint, parseSignatureInput, signatureBase, type KeyDirectories } from "../webbotauth.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const DEMO_DIR = path.join(ROOT, "data", "traffic", "demo");
const REPORT_DIR = path.join(ROOT, "data", "traffic");
const START = Date.UTC(2026, 10, 16, 16, 0, 0); // 17 Nov 2026 00:00 SGT
const DAYS = 14;
const GENERATED_AT = "2026-12-06T00:00:00.000Z";

// ---------- seeded randomness ----------
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rand = mulberry32(20261206);
const R = {
  float: (a: number, b: number) => a + rand() * (b - a),
  int: (a: number, b: number) => Math.floor(a + rand() * (b - a + 1)),
  pick: <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)],
  chance: (p: number) => rand() < p,
  /** Poisson-ish count around a mean. */
  count: (mean: number) => Math.max(0, Math.round(mean + (rand() + rand() + rand() - 1.5) * Math.sqrt(mean) * 1.4)),
  hex: (n: number) => Array.from({ length: n }, () => Math.floor(rand() * 16).toString(16)).join(""),
  /** Human dwell time between pages, seconds (log-normal-ish, 8 s – 4 min). */
  dwell: () => Math.min(240, Math.max(8, Math.exp(R.float(2.4, 4.4)))),
};

// ---------- addresses ----------
const reg = defaultRegistry();
function ipFromList(listId: string, salt: number): string {
  const list = reg.ipFile.lists[listId];
  const v4 = list.prefixes.filter((p) => !p.includes(":"));
  const cidr = v4[salt % v4.length];
  const [base, len] = cidr.split("/");
  const n = base.split(".").reduce((a, o) => a * 256 + Number(o), 0);
  const size = 2 ** (32 - Number(len));
  const host = size <= 2 ? 0 : 1 + ((salt * 7919) % (size - 2));
  const ip = n + host;
  return [ip >>> 24, (ip >>> 16) & 255, (ip >>> 8) & 255, ip & 255].join(".");
}
const TEST_NETS = ["192.0.2", "198.51.100", "203.0.113"];
function personIp(): string {
  return R.chance(0.25) ? `2001:db8:${R.hex(4)}:${R.hex(4)}::${R.hex(3)}` : `${R.pick(TEST_NETS)}.${R.int(1, 254)}`;
}
// Undeclared agents and spoofers come from published cloud ranges.
const awsIp = () => ipFromList("cloud-aws-ec2", R.int(0, 100000));
const gcpIp = () => ipFromList("cloud-gcp", R.int(0, 100000));

// ---------- user agents ----------
const CHROME = (v: number) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36`;
const MAC_CHROME = (v: number) => `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Safari/537.36`;
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1";
const ANDROID = (v: number) => `Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Mobile Safari/537.36`;
const SAFARI_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15";
const humanUa = () => R.pick([CHROME(R.int(140, 143)), MAC_CHROME(R.int(141, 143)), IPHONE, IPHONE, ANDROID(R.int(141, 143)), SAFARI_MAC]);
const BOT_UA: Record<string, string> = {
  googlebot: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  bingbot: "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  applebot: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)",
  gptbot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.4; +https://openai.com/gptbot)",
  "oai-searchbot": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot",
  "chatgpt-user": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
  claudebot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
  "claude-searchbot": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)",
  "claude-user": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)",
  perplexitybot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
  "perplexity-user": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)",
  ccbot: "CCBot/2.0 (https://commoncrawl.org/faq/)",
  bytespider: "Mozilla/5.0 (Linux; Android 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 (compatible; Bytespider; spider-feedback@bytedance.com)",
  "meta-externalagent": "meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
  "claude-agent": `${CHROME(143)} Claude-Agent/1.0`,
  "google-agent": `${CHROME(143)} (compatible; Google-Agent; +https://developers.google.com/search/docs/crawling-indexing/google-user-triggered-fetchers)`,
};
const BOT_LIST: Record<string, string> = {
  googlebot: "google-common",
  bingbot: "bing-bot",
  applebot: "apple-bot",
  gptbot: "openai-gptbot",
  "oai-searchbot": "openai-searchbot",
  "chatgpt-user": "openai-chatgpt-user",
  claudebot: "anthropic-bots",
  "claude-searchbot": "anthropic-bots",
  "claude-user": "anthropic-bots",
  perplexitybot: "perplexity-bot",
  "perplexity-user": "perplexity-user",
  ccbot: "commoncrawl-ccbot",
  "claude-agent": "anthropic-sail-agent",
  "google-agent": "google-user-agents",
};
const botIp = (id: string) => (BOT_LIST[id] ? ipFromList(BOT_LIST[id], R.int(0, 100000)) : awsIp());

// ---------- request model ----------
interface Req {
  t: number;
  ip: string;
  ua: string;
  method?: string;
  path: string;
  status?: number;
  bytes?: number;
  referer?: string;
  headers?: Record<string, string>;
  asn?: number;
}

interface Venue {
  slug: string;
  name: string;
  type: "hotel" | "restaurant";
  host: string;
  engine: string;
  format: LogFormat;
  snippet: boolean;
  content: string[];
  extra: string[];
  handoffPath: (token: string) => string;
  confirmation: (ref: string) => string;
  site: SiteConfig;
}

const HOTEL: Venue = {
  slug: "harbourview-hotel",
  name: "Harbourview Hotel Singapore (SYNTHETIC)",
  type: "hotel",
  host: "www.harbourview-hotel.example",
  engine: "be.synxis.com",
  format: "nginx",
  snippet: true,
  content: ["/rooms", "/rooms/deluxe-king", "/rooms/harbour-suite", "/rooms/family-room", "/offers", "/offers/stay-longer", "/offers/breakfast-included"],
  extra: ["/dining", "/spa", "/meetings", "/contact", "/about", "/gallery"],
  handoffPath: (tok) => `/book?engine=be.synxis.com&chain=00000&hotel=00000&al_sid=${tok}`,
  confirmation: (ref) => `/booking/confirmation?ref=${ref}`,
  site: mergeSite({ name: "Harbourview Hotel Singapore (SYNTHETIC)", type: "hotel", engines: ["be.synxis.com"] }),
};

const RESTAURANT: Venue = {
  slug: "tanjong-table",
  name: "Tanjong Table (SYNTHETIC)",
  type: "restaurant",
  host: "www.tanjong-table.example",
  engine: "www.sevenrooms.com",
  format: "cloudflare-json",
  snippet: false,
  content: ["/menu", "/menu/dinner", "/menu/lunch", "/menu/drinks", "/private-dining", "/dining/chefs-table"],
  extra: ["/about", "/gallery", "/contact", "/events", "/gift-cards"],
  handoffPath: (tok) => `/reservations?engine=www.sevenrooms.com&venue=tanjongtable&al_sid=${tok}`,
  confirmation: (ref) => `/reservations/thank-you?ref=${ref}`,
  site: mergeSite({ name: "Tanjong Table (SYNTHETIC)", type: "restaurant", engines: ["sevenrooms.com"] }),
};

const SG_ISP_ASN = [7473, 4657, 17547, 9506, 55430]; // Singtel, StarHub, M1, Singtel Fibre, StarHub Fibre (public routing data)
const SEARCH_REF = ["https://www.google.com/", "https://www.google.com.sg/", "https://www.bing.com/", undefined, undefined, "https://www.instagram.com/", "https://www.tripadvisor.com.sg/"];
const AI_REF = [
  ["https://chatgpt.com/", "ChatGPT"],
  ["https://www.perplexity.ai/", "Perplexity"],
  ["https://gemini.google.com/", "Gemini"],
  ["https://claude.ai/", "Claude"],
] as const;

const bookings: Record<string, { id: string; time: number; engine: string; token?: string; value: number; source: string }[]> = { hotel: [], restaurant: [] };
let bookingSeq = 1000;
/** Ground truth for every generated session (first request), used to score the classifier on the demo. */
type TruthKind = "human" | "ai-referred" | "local-agent" | "crawler" | "fetcher" | "agent-declared" | "agent-signed" | "agent-forged" | "agent-undeclared" | "agent-headless" | "spoof" | "other-bot";
let truth: { ip: string; ua: string; t: number; kind: TruthKind }[] = [];
const newToken = () => R.hex(12);

function browserHeaders(ua: string, lang = "en-SG,en;q=0.9"): Record<string, string> {
  const h: Record<string, string> = { "accept-language": lang };
  const m = /Chrome\/(\d+)/.exec(ua);
  if (m && !/Mobile/.test(ua)) h["sec-ch-ua"] = `"Chromium";v="${m[1]}", "Google Chrome";v="${m[1]}", "Not=A?Brand";v="24"`;
  return h;
}

function beacon(page: string, ref: string | undefined, ix: number, vw: number, vh: number, flags: { wd?: boolean; hl?: boolean } = {}): string {
  const q = new URLSearchParams({ p: page, r: ref ? new URL(ref).hostname : "", t: String(R.int(300, 2400)), ix: String(ix), vw: String(vw), vh: String(vh), wd: flags.wd ? "1" : "0", hl: flags.hl ? "1" : "0" });
  return `/_al/b?${q}`;
}

/** A browser page view with its first-visit assets and (for the hotel) the snippet beacon. */
function pageView(out: Req[], v: Venue, base: Omit<Req, "path" | "t">, t: number, page: string, opts: { first: boolean; ix: number; vw: number; vh: number; flags?: { wd?: boolean; hl?: boolean }; ref?: string }) {
  out.push({ ...base, t, path: page, referer: opts.ref, bytes: R.int(18000, 64000) });
  if (opts.first) {
    for (const a of ["/assets/site.css", "/assets/site.js", page === "/" ? "/img/hero.webp" : "/img/header.webp"]) out.push({ ...base, t: t + R.int(80, 600), path: a, referer: `https://${v.host}${page}`, bytes: R.int(4000, 180000) });
  } else if (R.chance(0.6)) out.push({ ...base, t: t + R.int(80, 500), path: `/img/${R.pick(["room-1", "room-2", "dish-1", "dish-2", "view", "lobby"])}.webp`, referer: `https://${v.host}${page}`, bytes: R.int(30000, 200000) });
  if (v.snippet) out.push({ ...base, t: t + R.int(1500, 4000), method: "GET", path: beacon(page, opts.ref, opts.ix, opts.vw, opts.vh, opts.flags), referer: `https://${v.host}${page}`, status: 204, bytes: 0 });
}

function humanSession(out: Req[], v: Venue, t0: number, kind: "normal" | "ai-referred" | "local-agent") {
  const ua = kind === "local-agent" ? MAC_CHROME(143) : humanUa();
  // Realism: some people browse through a VPN / cloud relay (data-centre IP) and some click through fast.
  const ip = R.chance(0.05) ? awsIp() : personIp();
  const quick = R.chance(0.12);
  const base = { ip, ua, headers: browserHeaders(ua, R.pick(["en-SG,en;q=0.9", "en-GB,en;q=0.9", "zh-CN,zh;q=0.9,en;q=0.8", "en-US,en;q=0.9"])), asn: R.pick(SG_ISP_ASN) };
  truth.push({ ip, ua, t: t0, kind: kind === "normal" ? "human" : kind });
  const aiRef = kind === "ai-referred" ? R.pick(AI_REF)[0] : undefined;
  const ref = aiRef ?? R.pick(SEARCH_REF);
  const entry = aiRef ? R.pick([...v.content.slice(0, 3), "/"]) : R.chance(0.7) ? "/" : R.pick(v.content);
  const pages = [entry];
  const n = R.int(1, 6);
  for (let i = 1; i < n; i++) pages.push(R.chance(0.7) ? R.pick(v.content) : R.pick(v.extra));
  const mobile = /Mobile|iPhone/.test(ua);
  const [vw, vh] = mobile ? R.pick([[390, 844], [412, 915], [393, 852]]) : R.pick([[1440, 900], [1536, 864], [1920, 1080], [1366, 768], [1680, 1050]]);
  let t = t0;
  pages.forEach((p, i) => {
    // A Comet-style agent in the person's own browser: same machine, same ISP, faster and no interaction.
    const local = kind === "local-agent";
    pageView(out, v, base, t, p, { first: i === 0, ix: local ? 0 : R.int(3, 40), vw, vh, ref: i === 0 ? ref : `https://${v.host}${pages[i - 1]}` });
    t += (local ? R.float(5, 9) : quick ? R.float(2.5, 9) : R.dwell()) * 1000;
  });
  const handoffP = kind === "ai-referred" ? 0.28 : kind === "local-agent" ? 0.6 : 0.11;
  if (R.chance(handoffP)) {
    const token = newToken();
    out.push({ ...base, t, path: v.handoffPath(token), status: 302, bytes: 0, referer: `https://${v.host}${pages.at(-1)}` });
    const convert = kind === "ai-referred" ? 0.45 : kind === "local-agent" ? 0.2 : 0.32;
    if (R.chance(convert)) {
      const bt = t + R.float(4, 22) * 60_000;
      const ref = `HV${bookingSeq++}`;
      bookings[v.type].push({ id: ref, time: bt, engine: v.engine, token: R.chance(0.65) ? token : undefined, value: v.type === "hotel" ? R.int(420, 1900) : R.int(160, 900), source: "website" });
      // Some engines send the guest back to the venue's confirmation page.
      if (R.chance(0.45)) out.push({ ...base, t: bt + R.int(2, 20) * 1000, path: v.confirmation(ref), referer: `https://${v.engine}/`, bytes: R.int(9000, 20000) });
    }
  }
}

function crawlerSession(out: Req[], v: Venue, t0: number, botId: string, n: number, opts: { ip?: string; assets?: boolean; robots?: boolean } = {}) {
  const ip = opts.ip ?? botIp(botId);
  const ua = BOT_UA[botId];
  let t = t0;
  truth.push({ ip, ua, t: t0, kind: opts.ip ? "spoof" : "crawler" });
  if (opts.robots !== false) {
    out.push({ ip, ua, t, path: "/robots.txt", bytes: 412 });
    t += R.int(500, 3000);
  }
  const all = ["/", ...v.content, ...v.extra, "/llms.txt", "/sitemap.xml"];
  for (let i = 0; i < n; i++) {
    out.push({ ip, ua, t, path: R.pick(all), bytes: R.int(12000, 60000), asn: botId === "googlebot" ? 15169 : undefined });
    t += R.float(1, 30) * 1000;
  }
}

/** One-off fetch triggered by a person asking an assistant: 1–3 pages, no robots.txt, no assets. */
function fetcherSession(out: Req[], v: Venue, t0: number, botId: string) {
  const ip = botIp(botId);
  const ua = BOT_UA[botId];
  truth.push({ ip, ua, t: t0, kind: "fetcher" });
  const pages = [R.pick(["/", ...v.content.slice(0, 4)])];
  if (R.chance(0.5)) pages.push(R.pick(v.content));
  if (R.chance(0.2)) pages.push(v.type === "hotel" ? "/offers" : "/menu/dinner");
  pages.forEach((p, i) => out.push({ ip, ua, t: t0 + i * R.int(200, 1500), path: p, bytes: R.int(12000, 60000) }));
}

/**
 * Agent browser modelled on round 2: a real Chrome in a cloud data centre walks home → content → booking
 * in ~40 s with machine-regular gaps and no pointer events, then hands off to the engine.
 */
function agentBrowserSession(out: Req[], v: Venue, t0: number, mode: "perplexity-like" | "gemini-like" | "claude-agent" | "google-agent" | "headless" | "chatgpt-signed" | "chatgpt-forged", key?: { kid: string; priv: KeyObject }) {
  const declared = mode === "claude-agent" ? "claude-agent" : mode === "google-agent" ? "google-agent" : null;
  const ua = declared ? BOT_UA[declared] : mode === "headless" ? CHROME(143).replace("Chrome/", "HeadlessChrome/") : CHROME(R.int(141, 143));
  const ip = declared ? botIp(declared) : mode === "gemini-like" ? gcpIp() : awsIp();
  const asn = mode === "gemini-like" ? 396982 : declared === "google-agent" ? 15169 : declared === "claude-agent" ? 396982 : 16509;
  const headers = browserHeaders(ua, "en-US,en;q=0.9");
  if (mode === "headless") delete headers["sec-ch-ua"];
  const base = { ip, ua, headers, asn };
  truth.push({ ip, ua, t: t0, kind: declared ? "agent-declared" : mode === "headless" ? "agent-headless" : mode === "chatgpt-signed" ? "agent-signed" : mode === "chatgpt-forged" ? "agent-forged" : "agent-undeclared" });
  const pages = ["/", R.pick(v.content.slice(0, 3)), R.pick(v.content)];
  if (R.chance(0.5)) pages.push(R.pick(v.content));
  const gap = R.float(6.5, 8.5);
  // Some agents pause to "think" between steps, which breaks the regular-timing signal.
  const jittery = R.chance(0.3);
  let t = t0;
  pages.forEach((p, i) => {
    const hdrs = mode.startsWith("chatgpt") && key ? signedHeaders(v, p, t, key, mode === "chatgpt-forged") : headers;
    pageView(out, v, { ...base, headers: { ...headers, ...hdrs } }, t, p, { first: i === 0, ix: 0, vw: 1280, vh: 720, flags: { wd: mode === "headless", hl: mode === "headless" } });
    t += (jittery ? R.float(4, 20) : gap) * 1000 + R.int(-300, 300);
  });
  if (mode === "headless" || mode === "chatgpt-forged") return;
  const token = newToken();
  out.push({ ...base, t, path: v.handoffPath(token), status: 302, bytes: 0, referer: `https://${v.host}${pages.at(-1)}` });
  // The agent stops at live availability; sometimes the person then books from the link it found.
  if (R.chance(0.12)) {
    const bt = t + R.float(6, 30) * 60_000;
    bookings[v.type].push({ id: `HV${bookingSeq++}`, time: bt, engine: v.engine, token: R.chance(0.7) ? token : undefined, value: v.type === "hotel" ? R.int(600, 2400) : R.int(200, 900), source: "website" });
  }
}

/** Web Bot Auth headers (RFC 9421 / draft-ietf-webbotauth) signed with the SYNTHETIC demo key. */
function signedHeaders(v: Venue, p: string, t: number, key: { kid: string; priv: KeyObject }, forged: boolean): Record<string, string> {
  const created = Math.floor(t / 1000);
  const sigAgent = 'sig1="https://chatgpt.com"';
  const raw = `("@authority" "signature-agent");created=${created};expires=${created + 300};keyid="${key.kid}";alg="ed25519";nonce="${R.hex(16)}";tag="web-bot-auth"`;
  const input = parseSignatureInput(`sig1=${raw}`)[0];
  const base = signatureBase({ method: "GET", host: v.host, path: p, headers: { "signature-agent": sigAgent }, time: t }, input)!;
  let sig = sign(null, Buffer.from(base), key.priv).toString("base64");
  if (forged) sig = sign(null, Buffer.from(base + "x"), key.priv).toString("base64");
  return { "signature-agent": sigAgent, "signature-input": `sig1=${raw}`, signature: `sig1=:${sig}:` };
}

function spoofSession(out: Req[], v: Venue, t0: number, claimed: "gptbot" | "googlebot" | "claudebot" | "perplexitybot") {
  // A scraper borrowing a famous bot's name from a cloud VM: many pages, fast.
  crawlerSession(out, v, t0, claimed, R.int(15, 45), { ip: awsIp(), robots: R.chance(0.3) });
}

function otherBotSession(out: Req[], v: Venue, t0: number) {
  const ua = R.pick(["python-requests/2.32.3", "curl/8.9.1", "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)", "Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)", "Go-http-client/2.0", ""]);
  const ip = awsIp();
  let t = t0;
  truth.push({ ip, ua, t: t0, kind: "other-bot" });
  for (let i = 0, n = R.int(1, 12); i < n; i++) {
    out.push({ ip, ua, t, path: R.pick(["/", ...v.content, "/wp-login.php", "/.env", "/xmlrpc.php"]), status: R.chance(0.3) ? 404 : 200, bytes: R.int(200, 40000) });
    t += R.int(200, 4000);
  }
}

const dayTime = (day: number, hourLo = 0, hourHi = 24) => START + day * 86_400_000 + R.float(hourLo, hourHi) * 3_600_000;
/** Visitors cluster in the SGT daytime and evening. */
const humanTime = (day: number) => dayTime(day, R.chance(0.85) ? 8 : 0, R.chance(0.85) ? 23 : 8);

function generate(v: Venue, key: { kid: string; priv: KeyObject }): Req[] {
  const out: Req[] = [];
  const hotel = v.type === "hotel";
  for (let d = 0; d < DAYS; d++) {
    const weekend = [5, 6].includes(new Date(START + d * 86_400_000 + 8 * 3_600_000).getUTCDay());
    // AI agent adoption grows over the fortnight (synthetic trend).
    const growth = 1 + d / DAYS;
    for (let i = 0, n = R.count((hotel ? 34 : 26) * (weekend ? 1.25 : 1)); i < n; i++) humanSession(out, v, humanTime(d), "normal");
    for (let i = 0, n = R.count(2.2 * growth); i < n; i++) humanSession(out, v, humanTime(d), "ai-referred");
    if (R.chance(0.35)) humanSession(out, v, humanTime(d), "local-agent");
    for (const [id, mean] of [["googlebot", 4], ["bingbot", 2], ["applebot", 1]] as const) for (let i = 0, n = R.count(mean); i < n; i++) crawlerSession(out, v, dayTime(d), id, R.int(3, 14));
    for (const [id, mean] of [["gptbot", 2], ["claudebot", 1.5], ["ccbot", 0.5], ["bytespider", 1.2], ["meta-externalagent", 1]] as const) for (let i = 0, n = R.count(mean); i < n; i++) crawlerSession(out, v, dayTime(d), id, R.int(4, 20));
    for (const [id, mean] of [["oai-searchbot", 1.5], ["perplexitybot", 1.2], ["claude-searchbot", 0.6]] as const) for (let i = 0, n = R.count(mean); i < n; i++) crawlerSession(out, v, dayTime(d), id, R.int(2, 8));
    for (const [id, mean] of [["chatgpt-user", 3], ["perplexity-user", 2], ["claude-user", 1.2]] as const) for (let i = 0, n = R.count(mean * growth); i < n; i++) fetcherSession(out, v, humanTime(d), id);
    // Agent browsers (round-2 shapes): Perplexity Computer on AWS-like cloud desktops, Gemini Task on Google Cloud.
    for (let i = 0, n = R.count((hotel ? 1.1 : 0.9) * growth); i < n; i++) agentBrowserSession(out, v, humanTime(d), "perplexity-like");
    for (let i = 0, n = R.count((hotel ? 0.7 : 0.9) * growth); i < n; i++) agentBrowserSession(out, v, humanTime(d), "gemini-like");
    if (R.chance(0.45)) agentBrowserSession(out, v, humanTime(d), "claude-agent");
    if (R.chance(0.25)) agentBrowserSession(out, v, humanTime(d), "google-agent");
    if (R.chance(0.4)) agentBrowserSession(out, v, humanTime(d), "chatgpt-signed", key);
    if (d % 6 === 3) agentBrowserSession(out, v, humanTime(d), "chatgpt-forged", key);
    if (R.chance(0.3)) agentBrowserSession(out, v, dayTime(d), "headless");
    if (R.chance(0.45)) spoofSession(out, v, dayTime(d), R.pick(["gptbot", "googlebot", "claudebot", "perplexitybot"] as const));
    for (let i = 0, n = R.count(3); i < n; i++) otherBotSession(out, v, dayTime(d));
  }
  // Bookings with no web session at all (phone, walk-in, OTA) stay unattributed.
  for (let d = 0; d < DAYS; d++) if (R.chance(0.5)) bookings[v.type].push({ id: `HV${bookingSeq++}`, time: humanTime(d), engine: v.engine, value: hotel ? R.int(380, 1500) : R.int(120, 700), source: R.pick(["phone", "email", "walk-in"]) });
  return out.sort((a, b) => a.t - b.t);
}

// ---------- scoring against ground truth ----------
function evaluate(sessions: Session[]): NonNullable<TrafficReport["evaluation"]> {
  const byKey = new Map<string, Session[]>();
  for (const s of sessions) {
    const k = `${s.ip} ${s.userAgent}`;
    byKey.set(k, [...(byKey.get(k) ?? []), s]);
  }
  const rows = new Map<TruthKind, { total: number; asAgent: number; possible: number; asHuman: number; asBot: number; spoofFlag: number }>();
  for (const t of truth) {
    // CLF timestamps have 1 s resolution; a session starts at its first request.
    const s = byKey.get(`${t.ip} ${t.ua}`)?.find((x) => Math.abs(Date.parse(x.start) - t.t) < 1500);
    const r = rows.get(t.kind) ?? { total: 0, asAgent: 0, possible: 0, asHuman: 0, asBot: 0, spoofFlag: 0 };
    r.total++;
    if (s) {
      const c = s.classification;
      if (c.class === "ai_agent_browser") r.asAgent++;
      else if (c.class === "human") {
        r.asHuman++;
        if ((c.agentProbability ?? 0) >= 0.35) r.possible++;
      } else r.asBot++;
      if (c.verification === "spoofed") r.spoofFlag++;
    }
    rows.set(t.kind, r);
  }
  return {
    note: "Scored against the generator's ground truth. Synthetic data only: real traffic will be harder.",
    rows: [...rows.entries()].map(([kind, r]) => ({ kind, ...r })).sort((a, b) => a.kind.localeCompare(b.kind)),
  };
}

// ---------- writers ----------
const pad = (n: number) => String(n).padStart(2, "0");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function clfTime(ms: number): string {
  const d = new Date(ms + 8 * 3_600_000); // SGT
  return `${pad(d.getUTCDate())}/${MON[d.getUTCMonth()]}/${d.getUTCFullYear()}:${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} +0800`;
}
const q = (s: string | undefined) => (s ? s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') : "-");

function toNginx(r: Req, v: Venue): string {
  const h = r.headers ?? {};
  const extras = [`host="${v.host}"`, `accept_language="${q(h["accept-language"])}"`, `sec_ch_ua="${q(h["sec-ch-ua"])}"`, `signature_agent="${q(h["signature-agent"])}"`, `signature_input="${q(h["signature-input"])}"`, `signature="${q(h.signature)}"`];
  return `${r.ip} - - [${clfTime(r.t)}] "${r.method ?? "GET"} ${r.path} HTTP/1.1" ${r.status ?? 200} ${r.bytes ?? 0} "${q(r.referer)}" "${q(r.ua)}" ${extras.join(" ")}`;
}

function toCloudflare(r: Req, v: Venue): string {
  return JSON.stringify({
    ClientIP: r.ip,
    ClientASN: r.asn ?? (r.ip.includes(":") || TEST_NETS.some((n) => r.ip.startsWith(n)) ? R.pick(SG_ISP_ASN) : 16509),
    ClientRequestHost: v.host,
    ClientRequestMethod: r.method ?? "GET",
    ClientRequestURI: r.path,
    ClientRequestUserAgent: r.ua,
    ClientRequestReferer: r.referer ?? "",
    EdgeResponseStatus: r.status ?? 200,
    EdgeResponseBytes: r.bytes ?? 0,
    EdgeStartTimestamp: new Date(r.t).toISOString(),
    RequestHeaders: Object.fromEntries(Object.entries(r.headers ?? {}).filter(([, x]) => x)),
  });
}

async function main() {
  await mkdir(DEMO_DIR, { recursive: true });
  // SYNTHETIC Web Bot Auth key standing in for a ChatGPT key directory, so the demo can show both a verified and a forged signature.
  // Derived from a fixed seed (PKCS#8 Ed25519 prefix + 32 bytes) so the demo is fully reproducible.
  const seedBytes = createHash("sha256").update("agentlens-demo-webbotauth-SYNTHETIC").digest();
  const privateKey = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seedBytes]), format: "der", type: "pkcs8" });
  const publicKey = createPublicKey(privateKey);
  const jwk = publicKey.export({ format: "jwk" });
  const kid = jwkThumbprint(jwk);
  const keys: KeyDirectories & { $comment: string } = {
    $comment: "SYNTHETIC demo key directory. Stands in for https://chatgpt.com/.well-known/http-message-signatures-directory so the demo can verify signatures offline. Not a real OpenAI key.",
    "https://chatgpt.com": { keys: [{ ...jwk, kid } as never] },
  } as never;
  await writeFile(path.join(DEMO_DIR, "webbotauth-keys.SYNTHETIC.json"), JSON.stringify(keys, null, 2) + "\n");
  const README = `# SYNTHETIC demo data — not real visitors

Generated by \`packages/traffic/src/demo/generate.ts\` (seeded and reproducible).
Two fictional Singapore venues on \`.example\` domains, 17–30 Nov 2026 (SGT):

| File | What |
|---|---|
| harbourview-hotel.SYNTHETIC.log | (not in git — run \`npm run traffic:demo\`) nginx Combined Log Format + key="value" header extras + snippet beacons (/_al/b) |
| *.sample.SYNTHETIC.* | every 40th line of each log, committed so you can see the format |
| harbourview-hotel.bookings.SYNTHETIC.csv | SynXis-style booking export (al_sid echoed for some bookings) |
| harbourview-hotel.site.json | funnel config |
| tanjong-table.SYNTHETIC.ndjson | (not in git — run \`npm run traffic:demo\`) Cloudflare Logpush http_requests (ClientASN + RequestHeaders) |
| tanjong-table.bookings.SYNTHETIC.ndjson | SevenRooms-style webhook events |
| tanjong-table.site.json | funnel config |
| webbotauth-keys.SYNTHETIC.json | demo Ed25519 key directory (stands in for chatgpt.com's) |

People use documentation-only addresses (RFC 5737 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24; RFC 3849 2001:db8::/32).
Vendor bots use addresses from the vendors' published ranges (so verification works); spoofers and undeclared
agent browsers use published AWS / Google Cloud ranges. Agent-browser sessions are modelled on the round-2 field
test (Perplexity Computer, Gemini Task): cloud IP, ~7–8 s between pages, no pointer events, booking handoff in ~40 s.
`;
  await writeFile(path.join(DEMO_DIR, "README.md"), README);

  let seed = 20261206;
  for (const v of [HOTEL, RESTAURANT]) {
    rand = mulberry32(seed++);
    truth = [];
    const reqs = generate(v, { kid, priv: privateKey });
    const ext = v.format === "nginx" ? "log" : "ndjson";
    const logFile = path.join(DEMO_DIR, `${v.slug}.SYNTHETIC.${ext}`);
    const header = v.format === "nginx" ? "# SYNTHETIC demo log — AgentLens traffic demo, not real visitors\n" : "";
    await writeFile(logFile, header + reqs.map((r) => (v.format === "nginx" ? toNginx(r, v) : toCloudflare(r, v))).join("\n") + "\n");
    // The full logs are large and reproducible, so git keeps only a short excerpt (see .gitignore).
    const sample = reqs.filter((_, i) => i % 40 === 0).slice(0, 250);
    await writeFile(path.join(DEMO_DIR, `${v.slug}.sample.SYNTHETIC.${ext}`), header + sample.map((r) => (v.format === "nginx" ? toNginx(r, v) : toCloudflare(r, v))).join("\n") + "\n");
    const siteFile = path.join(DEMO_DIR, `${v.slug}.site.json`);
    await writeFile(siteFile, JSON.stringify({ ...v.site, $comment: "SYNTHETIC demo site config" }, null, 2) + "\n");
    const bs = bookings[v.type].sort((a, b) => a.time - b.time);
    let bookingFile: string;
    if (v.type === "hotel") {
      bookingFile = path.join(DEMO_DIR, `${v.slug}.bookings.SYNTHETIC.csv`);
      await writeFile(bookingFile, "# SYNTHETIC demo booking export\nbooking_id,created_at,engine,al_sid,amount,currency,source\n" + bs.map((b) => [b.id, new Date(b.time).toISOString(), b.engine, b.token ?? "", b.value, "SGD", b.source].join(",")).join("\n") + "\n");
    } else {
      bookingFile = path.join(DEMO_DIR, `${v.slug}.bookings.SYNTHETIC.ndjson`);
      await writeFile(bookingFile, bs.map((b) => JSON.stringify({ event: "reservation.created", reservation_id: b.id, created_at: new Date(b.time).toISOString(), engine: b.engine, al_sid: b.token, total: b.value, currency: "SGD", source: b.source, synthetic: true })).join("\n") + "\n");
    }

    // Same pipeline as `agentlens traffic`.
    const { readFile } = await import("node:fs/promises");
    const text = await readFile(logFile, "utf8");
    const { records, errors } = parseLog(text, v.format);
    const sessions = sessionize(records, v.site, { keys });
    const btext = await readFile(bookingFile, "utf8");
    const report = buildReport(sessions, {
      site: v.site,
      input: path.basename(logFile),
      format: v.format,
      records: records.length,
      parseErrors: errors.length,
      bookings: v.type === "hotel" ? parseBookingsCsv(btext) : parseBookingsJson(btext),
      synthetic: true,
      generatedAt: GENERATED_AT,
    });
    report.evaluation = evaluate(sessions);
    await writeFile(path.join(REPORT_DIR, `${v.slug}.report.json`), JSON.stringify(report, null, 2) + "\n");
    await writeFile(path.join(REPORT_DIR, `${v.slug}.report.html`), renderHtml(report));
    const ai = report.classes.ai_agent_browser.sessions + report.classes.ai_user_fetcher.sessions + report.classes.ai_search_crawler.sessions + report.classes.ai_training_crawler.sessions;
    console.log(`✓ ${v.name}: ${records.length} requests, ${sessions.length} sessions, ${ai} AI, ${report.classes.ai_agent_browser.sessions} agent browsers, ${report.spoofs.length} spoof IPs, ${report.attribution?.bookings} bookings`);
  }
  await writeFile(
    path.join(REPORT_DIR, "index.json"),
    JSON.stringify({ synthetic: true, generatedAt: GENERATED_AT, reports: [HOTEL, RESTAURANT].map((v) => ({ slug: v.slug, name: v.name, type: v.type, file: `${v.slug}.report.json` })) }, null, 2) + "\n",
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
