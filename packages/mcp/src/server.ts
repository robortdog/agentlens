import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { about, findVenue, leaderboard, previewRows } from "./queries";
import type { Dataset } from "./types";

export const SERVER_INFO = { name: "agentlens", title: "AgentLens", version: "0.1.0" };

const INSTRUCTIONS =
  "AgentLens measures whether AI agents can find and use Singapore hotel and restaurant websites. " +
  "This server is read-only and needs no login. Call `preview` first to see the data shape, " +
  "`list_leaderboard` for the ranking (filter by type), and `get_venue` for one venue's checks and suggested fixes. " +
  "All data is from a real scan on 6 Dec 2026; scores are a website scan, not a booking attempt.";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const aboutSchema = z.object({
  dataset: z.string(),
  venuesScanned: z.number(),
  scanFinishedAt: z.string(),
  dataKind: z.literal("real"),
  howToRead: z.string(),
  notIncluded: z.string(),
  source: z.string(),
  repository: z.string(),
});

const rowSchema = z.object({
  rank: z.number().describe("Position within the venue's own type (hotels and restaurants are ranked separately)"),
  slug: z.string().describe("Stable id; pass it to get_venue"),
  name: z.string(),
  type: z.enum(["hotel", "restaurant"]),
  score: z.number().describe("0-100 agent-readiness score from the website scan"),
  grade: z.string().describe("A (best) to E"),
  tier: z.string(),
  bookingEngine: z.string().nullable().describe("Booking engine detected behind the site, or null if none was visible"),
  botAccess: z.string().describe("open | agent-challenged | agent-blocked | all-blocked | unreachable"),
  agentTest: z.string().nullable().describe("What a consumer AI agent did in the 5 Dec 2026 manual field test; null = not field-tested"),
  website: z.string(),
});

const venueSchema = rowSchema.omit({ rank: true }).extend({
  host: z.string(),
  scannedAt: z.string(),
  maxScore: z.number(),
  scoreByCategory: z.record(z.string(), z.object({ points: z.number(), max: z.number() })),
  bookingEngineKind: z.string(),
  cdn: z.string().nullable(),
  llmsTxtFound: z.boolean(),
  schemaOrgEntityFound: z.boolean(),
  bookingPathsDisallowedInRobots: z.array(z.string()),
  researchNotes: z.string().nullable(),
  cloudflareScore: z.number().nullable().describe("Cloudflare agent-readiness score recorded in the field study, for comparison"),
  cloudflareLevel: z.string().nullable(),
  checks: z.array(
    z.object({ id: z.string(), category: z.string(), label: z.string(), status: z.string(), points: z.number(), max: z.number(), detail: z.string() }),
  ),
  fixes: z.array(z.object({ priority: z.number().describe("Score points the fix would win back; highest first"), text: z.string() })),
  errors: z.array(z.string()),
});

/** `content` mirrors `structuredContent` as JSON text so clients that ignore structured output still see everything. */
function result<T extends Record<string, unknown>>(value: T) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }], structuredContent: value };
}

export function createServer(data: Dataset): McpServer {
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });

  server.registerTool(
    "preview",
    {
      title: "Preview the AgentLens data",
      description:
        "Start here. Returns a small real sample (top 3 hotels and top 2 restaurants in Singapore by agent-readiness score) plus an explanation of every field. No arguments, no setup.",
      inputSchema: z.object({}),
      outputSchema: z.object({ about: aboutSchema, sample: z.array(rowSchema), next: z.string() }),
      annotations: READ_ONLY,
    },
    async () =>
      result({
        about: about(data),
        sample: previewRows(data),
        next: "Use list_leaderboard for all venues (optionally type='hotel' or 'restaurant'), then get_venue with a slug for the full check list.",
      }),
  );

  server.registerTool(
    "list_leaderboard",
    {
      title: "List the Singapore agent-readiness leaderboard",
      description:
        "Lists the scanned Singapore venues, best score first. Answers questions like 'which Singapore hotels are easiest for AI agents to book?'. Filter with type and min_score; limit caps the row count.",
      inputSchema: z.object({
        type: z.enum(["hotel", "restaurant"]).optional().describe("Only hotels or only restaurants. Omit for both."),
        min_score: z.number().min(0).max(100).optional().describe("Only venues scoring at least this (0-100)."),
        limit: z.number().int().min(1).max(50).optional().describe("Maximum rows to return. Omit for all."),
      }),
      outputSchema: z.object({ about: aboutSchema, count: z.number(), venues: z.array(rowSchema) }),
      annotations: READ_ONLY,
    },
    async ({ type, min_score, limit }) => {
      const venues = leaderboard(data, { type, minScore: min_score, limit });
      return result({ about: about(data), count: venues.length, venues });
    },
  );

  server.registerTool(
    "get_venue",
    {
      title: "Get one venue's scan result",
      description:
        "Returns one venue's full result: score by category, every check with its outcome, the booking engine found, bot access, the field-test note, and the fixes AgentLens suggests. Pass a slug from list_leaderboard (for example 'goodwood-park-hotel'); a venue name also works.",
      inputSchema: z.object({ venue: z.string().min(1).describe("Venue slug (preferred) or name, e.g. 'marina-bay-sands' or 'Fullerton'") }),
      outputSchema: z.object({ about: aboutSchema, venue: venueSchema }),
      annotations: READ_ONLY,
    },
    async ({ venue }) => {
      const found = findVenue(data, venue);
      if (!found) {
        const slugs = data.venues.map((v) => v.slug).join(", ");
        return { content: [{ type: "text", text: `No venue matches "${venue}". Known slugs: ${slugs}` }], isError: true };
      }
      return result({ about: about(data), venue: found });
    },
  );

  return server;
}
