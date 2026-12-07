import type { Dataset, Venue, VenueType } from "./types";

export const SITE_URL = "https://robortdog.github.io/agentlens/";
export const REPO_URL = "https://github.com/robortdog/agentlens";

/** Sent with every tool result, so an agent that only sees one response still knows what the numbers mean. */
export function about(data: Dataset) {
  return {
    dataset: "AgentLens Singapore agent-readiness scan (Phase 1)",
    venuesScanned: data.count,
    scanFinishedAt: data.generatedAt,
    dataKind: "real" as const,
    howToRead:
      "score (0-100) comes from a read-only scan of each venue's public website: can an AI agent get in (access), is there an online booking engine it can reach (booking), can it read the basic facts (facts), and are there machine-readable entry points (discovery). It is not a booking attempt. agentTest is a separate note from a manual field test on 5 Dec 2026 in which a consumer AI agent was asked to check availability; null means that venue was not field-tested. Field tests showed the score does not reliably predict whether an agent can book.",
    notIncluded:
      "Phase 2 journey replays and the Phase 3 traffic analytics demo are not served here. The traffic demo is synthetic data.",
    source: SITE_URL,
    repository: REPO_URL,
  };
}

export interface LeaderboardRow {
  rank: number;
  slug: string;
  name: string;
  type: VenueType;
  score: number;
  grade: string;
  tier: string;
  bookingEngine: string | null;
  botAccess: string;
  agentTest: string | null;
  website: string;
}

/** Rank is the position inside the venue's own type (hotels and restaurants are ranked separately, as on the dashboard). */
export function leaderboard(data: Dataset, opts: { type?: VenueType; minScore?: number; limit?: number } = {}): LeaderboardRow[] {
  const counters: Record<string, number> = {};
  const rows = data.venues.map((v) => {
    counters[v.type] = (counters[v.type] ?? 0) + 1;
    return {
      rank: counters[v.type],
      slug: v.slug,
      name: v.name,
      type: v.type,
      score: v.score,
      grade: v.grade,
      tier: v.tier,
      bookingEngine: v.bookingEngine,
      botAccess: v.botAccess,
      agentTest: v.agentTest,
      website: v.website,
    };
  });
  const filtered = rows.filter((r) => (!opts.type || r.type === opts.type) && r.score >= (opts.minScore ?? 0));
  return opts.limit ? filtered.slice(0, opts.limit) : filtered;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Exact slug first, then a forgiving name match ("Fullerton" finds "The Fullerton Hotel Singapore"). */
export function findVenue(data: Dataset, query: string): Venue | null {
  const q = norm(query);
  if (!q) return null;
  return (
    data.venues.find((v) => v.slug === query.trim().toLowerCase()) ??
    data.venues.find((v) => norm(v.slug) === q || norm(v.name) === q) ??
    data.venues.find((v) => norm(v.name).includes(q) || norm(v.slug).includes(q)) ??
    null
  );
}

/** A small, fixed sample: the top three hotels and top two restaurants. */
export function previewRows(data: Dataset): LeaderboardRow[] {
  return [...leaderboard(data, { type: "hotel", limit: 3 }), ...leaderboard(data, { type: "restaurant", limit: 2 })];
}
