import type {
  BookingResult,
  BotAccessResult,
  Check,
  CheckCategory,
  DiscoveryResult,
  RobotsResult,
  SchemaResult,
  ScoreResult,
} from "./types.js";

/**
 * AgentLens score (0–100). Our own model, weighted toward one question:
 * "Can an AI agent acting for a guest get from your website to live availability?"
 *
 *   access     30  – can an agent load the site at all (bot walls, robots rules for user-triggered agents)
 *   booking    35  – is there a reachable booking engine, and is it one agents are known to operate
 *   facts      25  – can an agent read the facts it needs (schema.org venue, hours, reservations)
 *   discovery  10  – the nice-to-haves (llms.txt, markdown, sitemap)
 *
 * Training-crawler blocks (GPTBot, Google-Extended…) are reported but never penalised:
 * opting out of training is a legitimate choice and does not affect booking.
 */

/** Engines where we have watched an AI agent reach live availability (Dec 2026 research). */
export const AGENT_PROVEN_ENGINES = new Set(["synxis", "sevenrooms", "tablecheck"]);

export interface ScoreInputs {
  robots: RobotsResult;
  discovery: DiscoveryResult;
  schema: SchemaResult;
  booking: BookingResult;
  access: BotAccessResult;
}

export function scoreScan(i: ScoreInputs): ScoreResult {
  const checks: Check[] = [
    ...accessChecks(i.access, i.robots),
    ...bookingChecks(i.booking, i.robots),
    ...factChecks(i.schema),
    ...discoveryChecks(i.discovery),
  ];

  // robots.txt that could not be fetched (network error, bot wall, 5xx) is "unverified", not "allowed":
  // only a clean 404 means "no rules".
  const st = i.robots.status;
  if (!i.robots.found && st !== 404 && st !== 410) {
    for (const c of checks) {
      if (["access.robots-user-agents", "access.robots-search", "booking.paths-allowed"].includes(c.id)) {
        Object.assign(c, {
          status: "warn",
          points: 0,
          detail: `robots.txt could not be read (${st === null ? "no response" : `HTTP ${st}`}), so these rules are unverified.`,
          fix: undefined,
        });
      }
    }
  }

  const byCategory = { access: z(), booking: z(), facts: z(), discovery: z() } as Record<
    CheckCategory,
    { points: number; max: number }
  >;
  for (const c of checks) {
    byCategory[c.category].points += c.points;
    byCategory[c.category].max += c.max;
  }
  const total = Math.round(checks.reduce((s, c) => s + c.points, 0));
  const max = checks.reduce((s, c) => s + c.max, 0);
  const { grade, tier, tierZh } = gradeFor(total);

  const fixes = checks
    .filter((c) => c.fix && (c.status === "fail" || c.status === "warn"))
    .map((c) => ({ priority: c.max - c.points, text: c.fix as string, checkId: c.id }))
    .sort((a, b) => b.priority - a.priority);

  return { total, max, grade, tier, tierZh, byCategory, checks, fixes };
}

const z = () => ({ points: 0, max: 0 });

export function gradeFor(total: number): Pick<ScoreResult, "grade" | "tier" | "tierZh"> {
  if (total >= 80) return { grade: "A", tier: "Agent-ready", tierZh: "代理就绪" };
  if (total >= 60) return { grade: "B", tier: "Agent-reachable", tierZh: "代理可达" };
  if (total >= 40) return { grade: "C", tier: "Partially ready", tierZh: "部分就绪" };
  if (total >= 20) return { grade: "D", tier: "Hard for agents", tierZh: "代理受阻" };
  return { grade: "E", tier: "Invisible to agents", tierZh: "代理不可见" };
}

function accessChecks(a: BotAccessResult, r: RobotsResult): Check[] {
  const out: Check[] = [];

  // 1. Can a self-declared AI agent load the homepage?
  const reach: Check = {
    id: "access.agent-reachable",
    category: "access",
    label: "Homepage loads for a declared AI agent",
    labelZh: "声明为 AI 代理时首页可访问",
    status: "pass",
    points: 15,
    max: 15,
    detail: "",
  };
  const st = (s: number | null) => (s === null ? "no response" : `HTTP ${s}`);
  switch (a.verdict) {
    case "open":
      reach.detail = a.browser.blocked
        ? `AI agent ${st(a.agent.status)} — let through. Our browser-UA request was blocked (${st(a.browser.status)}${a.browser.markers.length ? `, ${a.browser.markers.join(", ")}` : ""}), so the site's bot rules are inconsistent, but declared agents get in.`
        : `Browser ${st(a.browser.status)}, AI agent ${st(a.agent.status)} — no difference in treatment.`;
      break;
    case "agent-challenged":
      Object.assign(reach, {
        status: "warn",
        points: 3,
        detail: `Browser ${st(a.browser.status)} but the AI-agent request got a ${a.agent.vendor ?? "bot"} challenge (${a.agent.markers.join(", ")}). Agents that announce themselves are stopped before they see a room or a table.`,
        fix: "Allow-list verified AI user agents (e.g. Cloudflare 'Verified Bots', Akamai bot categories) on the homepage and booking paths instead of challenging them.",
      });
      break;
    case "agent-blocked":
      Object.assign(reach, {
        status: "fail",
        points: 0,
        detail: `Browser ${st(a.browser.status)} but AI agent ${st(a.agent.status)}${a.agent.markers.length ? ` (${a.agent.markers.join(", ")})` : ""}. The site blocks agents that identify themselves.`,
        fix: "Stop blocking AI user agents on public pages. Agents acting for a guest are customers, not scrapers — rate-limit instead of blocking.",
      });
      break;
    case "all-blocked":
      Object.assign(reach, {
        status: "warn",
        points: 6,
        detail: `Both the browser-UA and AI-agent requests were blocked (${st(a.browser.status)} / ${st(a.agent.status)}${a.browser.markers.length ? `, ${a.browser.markers.join(", ")}` : ""}). Automated clients from data centres are walled off. Agent modes that drive a real remote browser may still get through (Marina Bay Sands blocked scanners but Gemini Task reached live rates), so this is partial credit, not zero.`,
        fix: "Review bot-protection rules: blanket blocks of non-residential traffic also stop legitimate AI agents and make your site unverifiable to them.",
      });
      break;
    case "unreachable":
      Object.assign(reach, {
        status: "fail",
        points: 0,
        detail: `The homepage could not be reached (${a.browser.error ?? a.agent.error ?? "network error"}).`,
        fix: "Make sure the homepage resolves and responds over HTTPS.",
      });
      break;
  }
  out.push(reach);

  // 2. robots.txt rules for user-triggered agents.
  const userAgents = r.agents.filter((x) => x.category === "user-agent");
  const blockedUA = userAgents.filter((x) => x.blockedSite);
  out.push({
    id: "access.robots-user-agents",
    category: "access",
    label: "robots.txt lets user-triggered AI agents in",
    labelZh: "robots.txt 允许用户触发的 AI 代理",
    status: blockedUA.length === 0 ? "pass" : blockedUA.length === userAgents.length ? "fail" : "warn",
    points: Math.round(10 * (1 - blockedUA.length / Math.max(userAgents.length, 1))),
    max: 10,
    detail: !r.found
      ? "No robots.txt found — nothing is disallowed, so agents are allowed by default."
      : blockedUA.length === 0
        ? `None of ${userAgents.map((x) => x.token).join(", ")} is disallowed from the site.`
        : `Disallowed: ${blockedUA.map((x) => `${x.token} (via ${x.matchedGroup === "*" ? "User-agent: *" : "own rule"})`).join(", ")}.`,
    fix:
      blockedUA.length === 0
        ? undefined
        : `Add explicit Allow rules for user-triggered agents, e.g. "User-agent: ChatGPT-User\\nAllow: /". These fetch pages only when a guest asks.`,
  });

  // 3. AI search crawlers.
  const search = r.agents.filter((x) => x.category === "search");
  const blockedSearch = search.filter((x) => x.blockedSite);
  out.push({
    id: "access.robots-search",
    category: "access",
    label: "AI search crawlers can index the site",
    labelZh: "AI 搜索爬虫可以索引网站",
    status: blockedSearch.length === 0 ? "pass" : "warn",
    points: Math.round(5 * (1 - blockedSearch.length / Math.max(search.length, 1))),
    max: 5,
    detail:
      blockedSearch.length === 0
        ? `${search.map((x) => x.token).join(", ")} are allowed — you can be cited in AI answers.`
        : `Blocked: ${blockedSearch.map((x) => x.token).join(", ")}. You may not be surfaced when a guest asks an AI for options.`,
    fix: blockedSearch.length ? "Allow OAI-SearchBot, PerplexityBot and Claude-SearchBot if you want to appear in AI search answers." : undefined,
  });

  // 4. Training crawlers: informational only.
  const training = r.agents.filter((x) => x.category === "training");
  const blockedTraining = training.filter((x) => x.blockedSite);
  out.push({
    id: "access.robots-training",
    category: "access",
    label: "Training crawlers (informational)",
    labelZh: "训练爬虫（仅供参考）",
    status: "info",
    points: 0,
    max: 0,
    detail: blockedTraining.length
      ? `Opted out of training for: ${blockedTraining.map((x) => x.token).join(", ")}. Not scored — this does not affect booking.`
      : "No training crawler is blocked. Not scored.",
  });
  return out;
}

function bookingChecks(b: BookingResult, r: RobotsResult): Check[] {
  const out: Check[] = [];
  const engine = b.primary;

  out.push({
    id: "booking.engine-detected",
    category: "booking",
    label: "Online booking engine found from the website",
    labelZh: "网站上可找到在线预订入口",
    status: engine ? "pass" : b.kind === "contact-only" ? "warn" : "fail",
    points: engine ? 15 : b.kind === "contact-only" ? 4 : 0,
    max: 15,
    detail: engine
      ? `${engine.name} — ${engine.evidence[0]?.where ?? "link"}: ${engine.evidence[0]?.value ?? ""}`
      : b.kind === "contact-only"
        ? `No online booking engine found; only ${[b.contact.phone && "phone", b.contact.email && "email"].filter(Boolean).join(" and ")} contact. An agent cannot check availability by phone.`
        : "No booking engine, booking link or contact link was found on the homepage or reservation page.",
    fix: engine
      ? undefined
      : "Link a real online booking engine (with live availability) from the homepage, using a plain <a href> link with the word 'Book' or 'Reserve'.",
  });

  let provenPts = 0;
  let provenDetail = "No online engine to assess.";
  let provenStatus: Check["status"] = "fail";
  if (engine) {
    if (AGENT_PROVEN_ENGINES.has(engine.id)) {
      provenPts = 10;
      provenStatus = "pass";
      provenDetail = `${engine.name}: in our Dec 2026 tests, AI agent modes reached live availability on this engine.`;
    } else if (engine.kind === "own-engine") {
      provenPts = 5;
      provenStatus = "warn";
      provenDetail = "A custom/chain engine. Agents can often operate it (Fullerton, MBS did work) but behaviour is unverified and widget friction is common.";
    } else {
      provenPts = 7;
      provenStatus = "warn";
      provenDetail = `${engine.name} is a known third-party engine, but we have not yet observed an AI agent completing an availability check on it.`;
    }
  }
  out.push({
    id: "booking.engine-agent-path",
    category: "booking",
    label: "Booking engine has a known agent path",
    labelZh: "预订引擎已验证可被代理操作",
    status: provenStatus,
    points: provenPts,
    max: 10,
    detail: provenDetail,
    fix:
      provenPts < 10 && engine
        ? "Make the availability step deep-linkable (dates and guests in the URL), keep guest counts on handover, and avoid pop-ups over the date picker."
        : undefined,
  });

  const userAgentBlocks = r.agents
    .filter((x) => x.category === "user-agent")
    .flatMap((x) => x.blockedBookingPaths.map((p) => `${p} (${x.token})`));
  const blocked = Array.from(new Set([...r.bookingPathsDisallowedForAll.map((p) => `${p} (all bots)`), ...userAgentBlocks]));
  out.push({
    id: "booking.paths-allowed",
    category: "booking",
    label: "Booking paths are not disallowed in robots.txt",
    labelZh: "robots.txt 未屏蔽预订路径",
    status: blocked.length ? "fail" : "pass",
    points: blocked.length ? 0 : 10,
    max: 10,
    detail: blocked.length
      ? `Disallowed: ${blocked.slice(0, 6).join(", ")}${blocked.length > 6 ? "…" : ""}. Well-behaved agents will refuse to open your booking flow.`
      : `Checked ${r.bookingPathsChecked.length} booking paths; none disallowed for AI user agents.`,
    fix: blocked.length
      ? "Allow user-triggered AI agents on booking paths (keep Disallow for training crawlers if you like). Protect the final submit step with rate limits, not robots rules."
      : undefined,
  });

  if (b.agentNotes.length) {
    out.push({
      id: "booking.agent-notes",
      category: "booking",
      label: "What we saw agents do on this engine",
      labelZh: "代理在此引擎上的实测表现",
      status: "info",
      points: 0,
      max: 0,
      detail: b.agentNotes.join(" "),
    });
  }
  return out;
}

function factChecks(s: SchemaResult): Check[] {
  const best = s.best;
  const out: Check[] = [];
  out.push({
    id: "facts.schema-venue",
    category: "facts",
    label: "schema.org Hotel / Restaurant markup",
    labelZh: "schema.org 酒店/餐厅结构化数据",
    status: best ? "pass" : "fail",
    points: best ? 8 : 0,
    max: 8,
    detail: best
      ? `Found ${best.type.join("/")}${best.name ? ` "${best.name}"` : ""} in JSON-LD (${s.jsonLdBlocks} block${s.jsonLdBlocks === 1 ? "" : "s"}).`
      : s.jsonLdBlocks
        ? `JSON-LD present (${s.allTypes.slice(0, 6).join(", ") || "no types"}) but no Hotel/LodgingBusiness/Restaurant/FoodEstablishment entity.`
        : "No JSON-LD structured data on the homepage.",
    fix: best ? undefined : "Add a JSON-LD block with @type Hotel (or Restaurant), name, address, telephone, priceRange and openingHours.",
  });

  const keyFields: [keyof NonNullable<typeof best>["fields"], string][] = [
    ["address", "address"],
    ["openingHours", "openingHours"],
    ["priceRange", "priceRange"],
    ["telephone", "telephone"],
  ];
  const have = best ? keyFields.filter(([k]) => Boolean(best.fields[k])) : [];
  const missing = keyFields.filter((f) => !have.includes(f)).map(([, n]) => n);
  out.push({
    id: "facts.schema-fields",
    category: "facts",
    label: "Key facts: address, hours, price range, phone",
    labelZh: "关键信息：地址、营业时间、价位、电话",
    status: !best ? "fail" : missing.length === 0 ? "pass" : "warn",
    points: best ? Math.round((7 * have.length) / keyFields.length) : 0,
    max: 7,
    detail: best
      ? missing.length
        ? `Missing: ${missing.join(", ")}.`
        : "All key fields present."
      : "No venue entity to read fields from.",
    fix: best && missing.length ? `Add ${missing.join(", ")} to the ${best.type[0]} JSON-LD.` : undefined,
  });

  const accepts = best?.fields.acceptsReservations;
  const acceptsOk = accepts === true || (typeof accepts === "string" && !/^false$/i.test(accepts));
  const reserve = Boolean(best?.fields.reserveAction);
  out.push({
    id: "facts.reservations",
    category: "facts",
    label: "Machine-readable reservations (acceptsReservations / ReserveAction)",
    labelZh: "机器可读的预订信息",
    status: acceptsOk && reserve ? "pass" : acceptsOk || reserve ? "warn" : "fail",
    points: (acceptsOk ? 5 : 0) + (reserve ? 5 : 0),
    max: 10,
    detail: `acceptsReservations: ${accepts === null || accepts === undefined ? "not set" : String(accepts)}; potentialAction ReserveAction: ${reserve ? "yes" : "no"}.`,
    fix:
      acceptsOk && reserve
        ? undefined
        : 'Declare "acceptsReservations" with your booking URL and a "potentialAction": {"@type": "ReserveAction", "target": "<booking URL with {date} placeholders>"} so agents can jump straight to availability.',
  });
  return out;
}

function discoveryChecks(d: DiscoveryResult): Check[] {
  return [
    {
      id: "discovery.llms-txt",
      category: "discovery",
      label: "llms.txt",
      labelZh: "llms.txt 文件",
      status: d.llmsTxt.found ? "pass" : "fail",
      points: d.llmsTxt.found ? 4 : 0,
      max: 4,
      detail: d.llmsTxt.found ? `Found (${d.llmsTxt.bytes} bytes).` : `Not found at ${d.llmsTxt.url}.`,
      fix: d.llmsTxt.found
        ? undefined
        : "Publish /llms.txt: a short Markdown summary with your booking link, room/menu pages, hours, and policies.",
    },
    {
      id: "discovery.markdown",
      category: "discovery",
      label: "Markdown for agents (Accept: text/markdown)",
      labelZh: "支持 Markdown 内容协商",
      status: d.markdown.supported ? "pass" : "fail",
      points: d.markdown.supported ? 3 : 0,
      max: 3,
      detail: d.markdown.supported
        ? `Homepage returned ${d.markdown.contentType}.`
        : `Homepage returned ${d.markdown.contentType ?? "nothing"} for Accept: text/markdown.`,
      fix: d.markdown.supported
        ? undefined
        : "Serve a Markdown version of key pages when agents send Accept: text/markdown (many CDNs can do this at the edge).",
    },
    {
      id: "discovery.sitemap",
      category: "discovery",
      label: "XML sitemap",
      labelZh: "XML 站点地图",
      status: d.sitemap.found ? "pass" : "fail",
      points: d.sitemap.found ? 3 : 0,
      max: 3,
      detail: d.sitemap.found ? `Found at ${d.sitemap.url} (via ${d.sitemap.source}).` : "No sitemap found in robots.txt or at /sitemap.xml.",
      fix: d.sitemap.found ? undefined : "Publish /sitemap.xml and reference it from robots.txt.",
    },
  ];
}
