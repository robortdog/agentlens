/** Shared types for scan results. The JSON written by the scanner follows these shapes. */

export type VenueType = "hotel" | "restaurant";

export interface FetchRecord {
  url: string;
  finalUrl: string;
  status: number;
  ok: boolean;
  contentType: string | null;
  headers: Record<string, string>;
  body: string;
  elapsedMs: number;
  error?: string;
}

// ---------- robots.txt ----------

export type AgentCategory = "training" | "search" | "user-agent";

export interface AiAgentRule {
  token: string;
  operator: string;
  category: AgentCategory;
  /** Which robots group applied: the agent's own token, "*" or none. */
  matchedGroup: string | null;
  /** Homepage ("/") disallowed for this agent. */
  blockedSite: boolean;
  /** Booking-related paths disallowed for this agent. */
  blockedBookingPaths: string[];
}

export interface RobotsResult {
  found: boolean;
  status: number | null;
  sitemaps: string[];
  agents: AiAgentRule[];
  /** Booking paths checked against robots for the generic "*" group. */
  bookingPathsChecked: string[];
  bookingPathsDisallowedForAll: string[];
  /** Raw robots text (truncated). */
  raw?: string;
}

// ---------- discovery ----------

export interface DiscoveryResult {
  llmsTxt: { found: boolean; status: number | null; bytes: number; url: string };
  markdown: { supported: boolean; contentType: string | null };
  sitemap: { found: boolean; url: string | null; source: "robots" | "default" | null };
}

// ---------- schema.org ----------

export interface SchemaEntity {
  type: string[];
  name: string | null;
  fields: {
    address: boolean;
    telephone: boolean;
    priceRange: boolean;
    openingHours: boolean;
    acceptsReservations: boolean | string | null;
    reserveAction: boolean;
    geo: boolean;
    url: boolean;
  };
}

export interface SchemaResult {
  jsonLdBlocks: number;
  parseErrors: number;
  allTypes: string[];
  relevant: SchemaEntity[];
  /** The best (most complete) relevant entity. */
  best: SchemaEntity | null;
}

// ---------- booking engines ----------

export type EngineKind = "hotel-engine" | "restaurant-platform" | "own-engine" | "contact-only" | "none";

export interface EngineMatch {
  id: string;
  name: string;
  kind: EngineKind;
  evidence: { where: "link" | "iframe" | "script" | "inline" | "form" | "page-url"; value: string; page: string }[];
}

export interface BookingResult {
  primary: EngineMatch | null;
  engines: EngineMatch[];
  kind: EngineKind;
  reservationPage: { url: string | null; fetched: boolean; status: number | null; skippedReason?: string };
  contact: { phone: boolean; email: boolean };
  /** Notes from our own agent tests about this engine, if any. */
  agentNotes: string[];
}

// ---------- bot access ----------

export type ProtectionVendor = "cloudflare" | "akamai" | "imperva" | "perimeterx" | "datadome" | "unknown";

export interface ProbeOutcome {
  label: string;
  userAgent: string;
  status: number | null;
  blocked: boolean;
  challenge: boolean;
  vendor: ProtectionVendor | null;
  markers: string[];
  bytes: number;
  error?: string;
}

export type AccessVerdict = "open" | "agent-blocked" | "agent-challenged" | "all-blocked" | "unreachable";

export interface BotAccessResult {
  browser: ProbeOutcome;
  agent: ProbeOutcome;
  verdict: AccessVerdict;
  cdn: string | null;
}

// ---------- score ----------

export type CheckStatus = "pass" | "warn" | "fail" | "info";

export type CheckCategory = "access" | "booking" | "facts" | "discovery";

export interface Check {
  id: string;
  category: CheckCategory;
  label: string;
  labelZh: string;
  status: CheckStatus;
  points: number;
  max: number;
  detail: string;
  fix?: string;
}

export interface ScoreResult {
  total: number;
  max: number;
  grade: "A" | "B" | "C" | "D" | "E";
  tier: string;
  tierZh: string;
  byCategory: Record<CheckCategory, { points: number; max: number }>;
  checks: Check[];
  fixes: { priority: number; text: string; checkId: string }[];
}

// ---------- full report ----------

export interface ResearchContext {
  cloudflareScore: number | null;
  cloudflareLevel: string | null;
  agentTest: string | null;
  notes: string | null;
}

export interface ScanResult {
  schemaVersion: 1;
  scanner: { name: "agentlens"; version: string; userAgent: string };
  scannedAt: string;
  input: string;
  url: string;
  finalUrl: string;
  host: string;
  venue?: { name: string; type: VenueType; slug: string; research?: ResearchContext };
  requests: number;
  robots: RobotsResult;
  discovery: DiscoveryResult;
  schema: SchemaResult;
  booking: BookingResult;
  access: BotAccessResult;
  score: ScoreResult;
  errors: string[];
}
