import { createHash } from "node:crypto";
import { classifyBrowserSession, classifyRequest, type ClassifyOptions } from "./classify.js";
import { parseBeacon } from "./heuristics.js";
import { defaultRegistry } from "./registry.js";
import type { SiteConfig } from "./site.js";
import type { FunnelReach, Handoff, LogRecord, Session } from "./types.js";

const ASSET = /\.(css|js|mjs|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|eot|mp4|webm|mp3|pdf|txt|xml|json)(\?|$)/i;

export const isAsset = (path: string) => ASSET.test(path) && !/^\/(robots\.txt|llms\.txt|sitemap[^/]*\.xml)/i.test(path);

const compile = (xs: string[]) => xs.map((x) => new RegExp(x, "i"));

export function sessionId(ip: string, ua: string, start: string): string {
  return createHash("sha256").update(`${ip}\u0000${ua}\u0000${start}`).digest("hex").slice(0, 12);
}

export function findHandoff(rec: LogRecord, site: SiteConfig, handoffRe = compile(site.handoff), confirmationRe = compile(site.confirmation)): Handoff | null {
  const [p, q = ""] = rec.path.split("?");
  if (confirmationRe.some((r) => r.test(p))) return null;
  const params = new URLSearchParams(q);
  let engine: string | undefined;
  for (const v of params.values()) {
    const host = site.engines.find((e) => v.toLowerCase().includes(e));
    if (host) {
      try {
        engine = new URL(v.includes("://") ? v : `https://${v}`).hostname;
      } catch {
        engine = host;
      }
      break;
    }
  }
  if (!engine && params.get("engine")) engine = params.get("engine")!;
  const isHandoffPath = handoffRe.some((r) => r.test(p) || r.test(rec.path));
  if (!isHandoffPath && !engine) return null;
  if (rec.status >= 400) return null;
  return { time: rec.time, engine, path: rec.path, token: params.get(site.tokenParam) ?? undefined };
}

/**
 * Groups requests into sessions (same IP + User-Agent, split after `sessionGapMinutes` of silence),
 * classifies each session and works out how far it got in the booking funnel.
 */
export function sessionize(records: LogRecord[], site: SiteConfig, opts: ClassifyOptions = {}): Session[] {
  const reg = opts.registry ?? defaultRegistry();
  const gapMs = site.sessionGapMinutes * 60_000;
  const re = { landing: compile(site.landing), content: compile(site.content), handoff: compile(site.handoff), confirmation: compile(site.confirmation) };
  const sorted = [...records].sort((a, b) => a.time.localeCompare(b.time));
  const logHasAssets = sorted.some((r) => isAsset(r.path));
  const open = new Map<string, LogRecord[][]>();
  for (const r of sorted) {
    const key = `${r.ip}\u0000${r.userAgent}`;
    const groups = open.get(key) ?? [];
    const last = groups.at(-1);
    if (last && Date.parse(r.time) - Date.parse(last.at(-1)!.time) <= gapMs) last.push(r);
    else groups.push([r]);
    open.set(key, groups);
  }

  const sessions: Session[] = [];
  for (const groups of open.values()) {
    for (const reqs of groups) {
      const first = reqs[0];
      const beaconReqs = reqs.filter((r) => r.path.startsWith(site.beaconPath));
      let pageReqs = reqs.filter((r) => !isAsset(r.path) && !r.path.startsWith(site.beaconPath) && r.method !== "HEAD" && r.method !== "OPTIONS");
      const assets = reqs.filter((r) => isAsset(r.path)).length;
      const beaconParams = beaconReqs.map((b) => ({ rec: b, q: new URLSearchParams(b.path.split("?")[1] ?? "") }));
      // Collector-only data (site on a hosted builder with no access logs): the beacons are the page views.
      if (!pageReqs.length && beaconParams.length)
        pageReqs = beaconParams.filter((b) => !b.q.get("h") && b.q.get("p")).map((b) => ({ ...b.rec, path: b.q.get("p")!, referer: b.q.get("r") ? `https://${b.q.get("r")}/` : undefined }));
      const handoffs = pageReqs.map((r) => findHandoff(r, site, re.handoff, re.confirmation)).filter((h): h is Handoff => h != null);
      // Snippet click beacons (h=1) record handoffs to engine links that bypass any /book redirect.
      for (const b of beaconParams)
        if (b.q.get("h") === "1") handoffs.push({ time: b.rec.time, engine: b.q.get("e") ?? undefined, path: b.q.get("p") ?? b.rec.path, token: b.q.get("s") ?? undefined });
      handoffs.sort((a, b) => a.time.localeCompare(b.time));
      const paths = pageReqs.map((r) => r.path.split("?")[0]);
      const funnel: FunnelReach = {
        landing: pageReqs.length > 0,
        content: paths.some((p) => re.content.some((r) => r.test(p))),
        handoff: handoffs.length > 0,
        confirmation: paths.some((p) => re.confirmation.some((r) => r.test(p))),
      };
      // Prefer a request that carries Web Bot Auth headers; otherwise the first one decides the rule-based class.
      const signed = reqs.find((r) => r.headers?.["signature-agent"] || r.headers?.["signature-input"]);
      let classification = classifyRequest(signed ?? first, { ...opts, registry: reg });
      if (classification.method === "default") {
        const t0 = Date.parse((pageReqs[0] ?? first).time);
        classification = classifyBrowserSession(
          {
            ip: first.ip,
            userAgent: first.userAgent,
            asn: first.asn,
            pages: pageReqs,
            assets,
            beacons: beaconReqs.filter((b) => !b.path.includes("h=1")).map((b) => parseBeacon(b.path)).filter((b) => b != null),
            headers: first.headers,
            secondsToHandoff: handoffs.length ? (Date.parse(handoffs[0].time) - t0) / 1000 : undefined,
            logHasAssets,
          },
          { ...opts, registry: reg },
        );
      }
      const referral = reg.aiReferrer(pageReqs.find((r) => r.referer)?.referer);
      sessions.push({
        id: sessionId(first.ip, first.userAgent, first.time),
        ip: first.ip,
        userAgent: first.userAgent,
        start: first.time,
        end: reqs.at(-1)!.time,
        requests: reqs,
        pages: paths,
        classification,
        funnel,
        handoffs,
        ...(referral && classification.class === "human" ? { aiReferral: referral } : {}),
      });
    }
  }
  return sessions.sort((a, b) => a.start.localeCompare(b.start));
}
