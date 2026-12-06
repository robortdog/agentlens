import { attributeBookings, type AttributionSummary } from "./attribution.js";
import { defaultRegistry, type Registry } from "./registry.js";
import type { SiteConfig } from "./site.js";
import { FUNNEL_STEPS, TRAFFIC_CLASSES, type BookingEvent, type FunnelStep, type Reason, type Session, type TrafficClass, type Verification } from "./types.js";

export const TRAFFIC_REPORT_VERSION = 1;

export interface TrafficReport {
  version: number;
  meta: {
    site: string;
    siteType: SiteConfig["type"];
    generatedAt: string;
    input: string;
    format: string;
    /** True for the demo data set. Always shown prominently. */
    synthetic: boolean;
    from: string | null;
    to: string | null;
    records: number;
    parseErrors: number;
    sessions: number;
    registryVersion: string;
    ipRangesVersion: string;
  };
  classes: Record<TrafficClass, { sessions: number; requests: number; pages: number }>;
  /** Sessions per class per day (session start, in the site's time zone). */
  byDay: ({ date: string } & Record<TrafficClass, number>)[];
  topPages: Record<TrafficClass, { path: string; hits: number }[]>;
  funnel: Record<TrafficClass, Record<FunnelStep, number>>;
  bots: { botId: string; name: string; vendor: string; class: TrafficClass; sessions: number; requests: number; verification: Partial<Record<Verification, number>> }[];
  spoofs: { claimed: string; ip: string; userAgent: string; sessions: number; requests: number; firstSeen: string; reason: string }[];
  agentBrowsers: { sessionId: string; start: string; probability: number; method: string; label: string; pages: string[]; reasons: Reason[]; handoff: boolean }[];
  possibleAgents: number;
  aiReferrals: { source: string; sessions: number; handoffs: number }[];
  /** Demo only: classifier scored against the generator's ground truth. */
  evaluation?: { note: string; rows: { kind: string; total: number; asAgent: number; possible: number; asHuman: number; asBot: number; spoofFlag: number }[] };
  attribution: (Omit<AttributionSummary, "rows"> & { rows: (Omit<AttributionSummary["rows"][number], "booking"> & { id: string; time: string; engine?: string; value?: number; currency?: string })[] }) | null;
}

const zero = <T>(f: () => T) => Object.fromEntries(TRAFFIC_CLASSES.map((c) => [c, f()])) as Record<TrafficClass, T>;

export function buildReport(
  sessions: Session[],
  ctx: { site: SiteConfig; input: string; format: string; records: number; parseErrors: number; bookings?: BookingEvent[]; synthetic?: boolean; registry?: Registry; generatedAt?: string; attributionWindowMinutes?: number },
): TrafficReport {
  const reg = ctx.registry ?? defaultRegistry();
  const classes = zero(() => ({ sessions: 0, requests: 0, pages: 0 }));
  const pageHits = zero(() => new Map<string, number>());
  const funnel = zero(() => Object.fromEntries(FUNNEL_STEPS.map((s) => [s, 0])) as Record<FunnelStep, number>);
  const days = new Map<string, Record<TrafficClass, number>>();
  const bots = new Map<string, TrafficReport["bots"][number]>();
  const spoofs = new Map<string, TrafficReport["spoofs"][number]>();
  const referrals = new Map<string, { sessions: number; handoffs: number }>();
  let possibleAgents = 0;
  const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.site.timezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" });
  const dayOf = (iso: string) => dayFmt.format(new Date(iso));

  for (const s of sessions) {
    const c = s.classification.class;
    classes[c].sessions++;
    classes[c].requests += s.requests.length;
    classes[c].pages += s.pages.length;
    for (const p of s.pages) pageHits[c].set(p, (pageHits[c].get(p) ?? 0) + 1);
    for (const step of FUNNEL_STEPS) if (s.funnel[step]) funnel[c][step]++;
    const day = dayOf(s.start);
    if (!days.has(day)) days.set(day, zero(() => 0));
    days.get(day)![c]++;
    const cl = s.classification;
    if (cl.botId) {
      const b = bots.get(cl.botId) ?? { botId: cl.botId, name: cl.botName!, vendor: cl.vendor!, class: c, sessions: 0, requests: 0, verification: {} };
      b.sessions++;
      b.requests += s.requests.length;
      b.verification[cl.verification] = (b.verification[cl.verification] ?? 0) + 1;
      bots.set(cl.botId, b);
    }
    if (cl.verification === "spoofed") {
      const key = `${cl.claimed}\u0000${s.ip}`;
      const sp = spoofs.get(key) ?? { claimed: cl.claimed!, ip: s.ip, userAgent: s.userAgent, sessions: 0, requests: 0, firstSeen: s.start, reason: cl.reasons.at(-1)?.detail ?? "" };
      sp.sessions++;
      sp.requests += s.requests.length;
      spoofs.set(key, sp);
    }
    if (c === "human" && (cl.agentProbability ?? 0) >= 0.35) possibleAgents++;
    if (s.aiReferral) {
      const r = referrals.get(s.aiReferral) ?? { sessions: 0, handoffs: 0 };
      r.sessions++;
      if (s.funnel.handoff) r.handoffs++;
      referrals.set(s.aiReferral, r);
    }
  }

  const agentBrowsers = sessions
    .filter((s) => s.classification.class === "ai_agent_browser")
    .map((s) => ({
      sessionId: s.id,
      start: s.start,
      probability: s.classification.agentProbability ?? s.classification.confidence,
      method: s.classification.method,
      label: s.classification.botName ?? (s.classification.method === "heuristics" ? "Undeclared agent browser (inferred)" : "Signed agent"),
      pages: s.pages.slice(0, 12),
      reasons: s.classification.reasons,
      handoff: s.funnel.handoff,
    }))
    .sort((a, b) => b.probability - a.probability || a.start.localeCompare(b.start));

  let attribution: TrafficReport["attribution"] = null;
  if (ctx.bookings) {
    const a = attributeBookings(sessions, ctx.bookings, { windowMinutes: ctx.attributionWindowMinutes });
    attribution = {
      ...a,
      rows: a.rows.map((r) => ({ id: r.booking.id, time: r.booking.time, engine: r.booking.engine, value: r.booking.value, currency: r.booking.currency, method: r.method, confidence: r.confidence, sessions: r.sessions })),
    };
  }

  const times = sessions.map((s) => s.start).sort();
  return {
    version: TRAFFIC_REPORT_VERSION,
    meta: {
      site: ctx.site.name,
      siteType: ctx.site.type,
      generatedAt: ctx.generatedAt ?? new Date().toISOString(),
      input: ctx.input,
      format: ctx.format,
      synthetic: ctx.synthetic ?? false,
      from: times[0] ?? null,
      to: sessions.map((s) => s.end).sort().at(-1) ?? null,
      records: ctx.records,
      parseErrors: ctx.parseErrors,
      sessions: sessions.length,
      registryVersion: reg.file.version,
      ipRangesVersion: reg.ipFile.version,
    },
    classes,
    byDay: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, counts]) => ({ date, ...counts })),
    topPages: Object.fromEntries(
      TRAFFIC_CLASSES.map((c) => [
        c,
        [...pageHits[c].entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, 10)
          .map(([path, hits]) => ({ path, hits })),
      ]),
    ) as TrafficReport["topPages"],
    funnel,
    bots: [...bots.values()].sort((a, b) => b.requests - a.requests),
    spoofs: [...spoofs.values()].sort((a, b) => b.requests - a.requests),
    agentBrowsers,
    possibleAgents,
    aiReferrals: [...referrals.entries()].map(([source, r]) => ({ source, ...r })).sort((a, b) => b.sessions - a.sessions),
    attribution,
  };
}
