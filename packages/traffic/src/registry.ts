import { readFileSync } from "node:fs";
import { CidrSet } from "./ip.js";
import type { TrafficClass } from "./types.js";

export interface BotDef {
  id: string;
  name: string;
  vendor: string;
  class: TrafficClass;
  tokens: string[];
  /** Keys into ip-ranges.json `lists`. */
  ipLists?: string[];
  /** Reverse-DNS suffixes for forward-confirmed reverse DNS. */
  rdns?: string[];
  /** Web Bot Auth Signature-Agent origins this bot signs with. */
  signatureAgents?: string[];
  source: string;
  checked: string | null;
  note?: string;
}

export interface SourceDef {
  id: string;
  url: string;
  checked: string | null;
  note?: string;
}

export interface BotRegistryFile {
  version: string;
  updated: string;
  classes: Record<TrafficClass, string>;
  sources: SourceDef[];
  controlTokens: { token: string; source: string; note: string }[];
  bots: BotDef[];
  genericBotPatterns: string[];
  /** ASN → provider name, for the data-centre heuristic. */
  cloudAsns: Record<string, string>;
  /** Referrer host → assistant name, for AI-referred humans. */
  aiReferrers: Record<string, string>;
}

export interface IpRangesFile {
  version: string;
  generated: string;
  lists: Record<string, { url: string; source: string; kind: "bot" | "cloud"; fetched: string | null; count: number; prefixes: string[]; stale?: boolean }>;
}

export interface Registry {
  file: BotRegistryFile;
  ipFile: IpRangesFile;
  bots: BotDef[];
  /** Finds the declared bot in a User-Agent (longest token wins, so "Googlebot-Image" beats "Googlebot"). */
  matchUserAgent(ua: string): { bot: BotDef; token: string } | null;
  matchSignatureAgent(origin: string): BotDef | null;
  genericBot(ua: string): string | null;
  ipSet(listId: string): CidrSet | null;
  /** Cloud-provider list that contains this IP (data-centre heuristic), if any. */
  cloudList(ip: string): string | null;
  cloudAsn(asn: number | undefined): string | null;
  /** Assistant name when the referrer is an AI assistant. */
  aiReferrer(referer: string | undefined): string | null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function loadDefaultData(): { bots: BotRegistryFile; ipRanges: IpRangesFile } {
  return {
    bots: JSON.parse(readFileSync(new URL("../data/bots.json", import.meta.url), "utf8")),
    ipRanges: JSON.parse(readFileSync(new URL("../data/ip-ranges.json", import.meta.url), "utf8")),
  };
}

export function createRegistry(file: BotRegistryFile, ipFile: IpRangesFile): Registry {
  const tokens = file.bots
    .flatMap((bot) => bot.tokens.map((token) => ({ bot, token, re: new RegExp(`(^|[^a-z0-9-])${escapeRe(token)}([^a-z0-9-]|$)`, "i") })))
    .sort((a, b) => b.token.length - a.token.length);
  const generic = file.genericBotPatterns.map((p) => ({ p, re: new RegExp(p, "i") }));
  const sets = new Map<string, CidrSet | null>();
  const ipSet = (id: string) => {
    if (!sets.has(id)) {
      const list = ipFile.lists[id];
      sets.set(id, list && list.prefixes.length ? new CidrSet(list.prefixes) : null);
    }
    return sets.get(id)!;
  };
  const cloudIds = Object.entries(ipFile.lists)
    .filter(([, l]) => l.kind === "cloud")
    .map(([id]) => id);
  const norm = (o: string) => o.trim().replace(/^"|"$/g, "").replace(/\/+$/, "").toLowerCase();
  return {
    file,
    ipFile,
    bots: file.bots,
    matchUserAgent(ua) {
      for (const t of tokens) if (t.re.test(ua)) return { bot: t.bot, token: t.token };
      return null;
    },
    matchSignatureAgent(origin) {
      const o = norm(origin);
      return file.bots.find((b) => b.signatureAgents?.some((s) => norm(s) === o)) ?? null;
    },
    genericBot(ua) {
      if (!ua.trim()) return "empty User-Agent";
      for (const g of generic) if (g.re.test(ua)) return g.p;
      return null;
    },
    ipSet,
    cloudList(ip) {
      for (const id of cloudIds) if (ipSet(id)?.has(ip)) return id;
      return null;
    },
    cloudAsn(asn) {
      return asn != null && !String(asn).startsWith("$") ? file.cloudAsns?.[String(asn)] ?? null : null;
    },
    aiReferrer(referer) {
      if (!referer) return null;
      let url: URL;
      try {
        url = new URL(referer.includes("://") ? referer : `https://${referer}`);
      } catch {
        return null;
      }
      const host = url.hostname.toLowerCase();
      for (const [h, name] of Object.entries(file.aiReferrers ?? {})) {
        if (h.startsWith("$")) continue;
        const [bare, ...rest] = h.split("/");
        const prefix = rest.length ? `/${rest.join("/")}` : "";
        if ((host === bare || host.endsWith(`.${bare}`)) && url.pathname.startsWith(prefix)) return name;
      }
      return null;
    },
  };
}

let cached: Registry | null = null;
/** The registry built from the committed data files (no network). */
export function defaultRegistry(): Registry {
  if (!cached) {
    const d = loadDefaultData();
    cached = createRegistry(d.bots, d.ipRanges);
  }
  return cached;
}
