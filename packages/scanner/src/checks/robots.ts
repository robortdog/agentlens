import type { AgentCategory, AiAgentRule, RobotsResult } from "../types.js";

/** Known AI crawlers and agents. Category drives how we score a block. */
export const AI_AGENTS: { token: string; operator: string; category: AgentCategory }[] = [
  // User-triggered agents: fetch a page because a person asked. Blocking these hurts bookings.
  { token: "ChatGPT-User", operator: "OpenAI", category: "user-agent" },
  { token: "Perplexity-User", operator: "Perplexity", category: "user-agent" },
  { token: "Claude-User", operator: "Anthropic", category: "user-agent" },
  { token: "MistralAI-User", operator: "Mistral", category: "user-agent" },
  // AI search crawlers: decide whether you show up in AI answers.
  { token: "OAI-SearchBot", operator: "OpenAI", category: "search" },
  { token: "PerplexityBot", operator: "Perplexity", category: "search" },
  { token: "Claude-SearchBot", operator: "Anthropic", category: "search" },
  // Training crawlers: blocking these is a legitimate content choice, scored neutral.
  { token: "GPTBot", operator: "OpenAI", category: "training" },
  { token: "Google-Extended", operator: "Google", category: "training" },
  { token: "ClaudeBot", operator: "Anthropic", category: "training" },
  { token: "Applebot-Extended", operator: "Apple", category: "training" },
  { token: "CCBot", operator: "Common Crawl", category: "training" },
  { token: "Bytespider", operator: "ByteDance", category: "training" },
  { token: "meta-externalagent", operator: "Meta", category: "training" },
  { token: "Amazonbot", operator: "Amazon", category: "training" },
];

/** Paths we always test, in addition to booking paths discovered on the homepage. */
export const DEFAULT_BOOKING_PATHS = ["/booking", "/booking/", "/book", "/reservations", "/reservations/", "/reservation", "/reserve", "/rooms"];

interface Rule {
  allow: boolean;
  path: string;
}
interface Group {
  agents: string[];
  rules: Rule[];
}

export interface ParsedRobots {
  groups: Group[];
  sitemaps: string[];
}

/** Parses robots.txt per RFC 9309 (groups, allow/disallow, sitemaps). */
export function parseRobots(text: string): ParsedRobots {
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (key === "allow" || key === "disallow") {
      lastWasAgent = false;
      if (!current) continue;
      // An empty Disallow means "allow everything" and adds no rule.
      if (key === "disallow" && value === "") continue;
      current.rules.push({ allow: key === "allow", path: value });
    } else if (key === "sitemap") {
      if (value) sitemaps.push(value);
    } else {
      lastWasAgent = false;
    }
  }
  return { groups, sitemaps };
}

/** Finds the group for a user-agent token; falls back to "*". */
export function groupFor(parsed: ParsedRobots, token: string): { group: Group | null; matched: string | null } {
  const t = token.toLowerCase();
  const specific = parsed.groups.filter((g) => g.agents.includes(t));
  if (specific.length) {
    return { group: { agents: [t], rules: specific.flatMap((g) => g.rules) }, matched: token };
  }
  const star = parsed.groups.filter((g) => g.agents.includes("*"));
  if (star.length) return { group: { agents: ["*"], rules: star.flatMap((g) => g.rules) }, matched: "*" };
  return { group: null, matched: null };
}

function patternToRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split("*")
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`);
}

/** Longest-match wins; Allow wins ties (RFC 9309). */
export function isAllowed(group: Group | null, path: string): boolean {
  if (!group) return true;
  let best: Rule | null = null;
  for (const rule of group.rules) {
    if (!patternToRegex(rule.path).test(path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) {
      best = rule;
    }
  }
  return best ? best.allow : true;
}

export function analyzeRobots(
  text: string | null,
  status: number | null,
  extraBookingPaths: string[] = [],
): RobotsResult {
  const bookingPaths = Array.from(new Set([...DEFAULT_BOOKING_PATHS, ...extraBookingPaths]));
  if (text === null) {
    return {
      found: false,
      status,
      sitemaps: [],
      agents: AI_AGENTS.map((a) => ({ ...a, matchedGroup: null, blockedSite: false, blockedBookingPaths: [] })),
      bookingPathsChecked: bookingPaths,
      bookingPathsDisallowedForAll: [],
    };
  }
  const parsed = parseRobots(text);
  const agents: AiAgentRule[] = AI_AGENTS.map((a) => {
    const { group, matched } = groupFor(parsed, a.token);
    return {
      ...a,
      matchedGroup: matched,
      blockedSite: !isAllowed(group, "/"),
      blockedBookingPaths: bookingPaths.filter((p) => !isAllowed(group, p)),
    };
  });
  const star = groupFor(parsed, "*").group;
  return {
    found: true,
    status,
    sitemaps: parsed.sitemaps,
    agents,
    bookingPathsChecked: bookingPaths,
    bookingPathsDisallowedForAll: bookingPaths.filter((p) => !isAllowed(star, p)),
    raw: text.slice(0, 4000),
  };
}

/** Is `path` allowed for our own crawler token? Used before fetching anything beyond the homepage. */
export function allowedForScanner(text: string | null, path: string, token = "AgentLens"): boolean {
  if (text === null) return true;
  const parsed = parseRobots(text);
  return isAllowed(groupFor(parsed, token).group, path);
}
