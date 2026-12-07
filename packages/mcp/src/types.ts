export type VenueType = "hotel" | "restaurant";

export interface Check {
  id: string;
  category: string;
  label: string;
  status: string;
  points: number;
  max: number;
  detail: string;
}

/** One scanned venue: a compact view of data/results/<slug>.json. */
export interface Venue {
  slug: string;
  name: string;
  type: VenueType;
  website: string;
  host: string;
  scannedAt: string;
  score: number;
  maxScore: number;
  grade: string;
  tier: string;
  scoreByCategory: Record<string, { points: number; max: number }>;
  bookingEngine: string | null;
  bookingEngineKind: string;
  botAccess: string;
  cdn: string | null;
  llmsTxtFound: boolean;
  schemaOrgEntityFound: boolean;
  bookingPathsDisallowedInRobots: string[];
  agentTest: string | null;
  researchNotes: string | null;
  cloudflareScore: number | null;
  cloudflareLevel: string | null;
  checks: Check[];
  fixes: { priority: number; text: string }[];
  errors: string[];
}

export interface Dataset {
  generatedAt: string;
  count: number;
  venues: Venue[];
}
