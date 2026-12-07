#!/usr/bin/env tsx
// Publishes the machine-readable entry points for AI agents into the static site (apps/web/public):
//   /llms.txt                    what AgentLens is, where the data lives, example questions
//   /data/leaderboard.json       every scanned venue, best score first
//   /data/venues/<slug>.json     one venue's checks and fixes
// Same dataset and field names as the MCP server (packages/mcp), built from data/results/*.json.
// Only real scan data is published here: no journey replays, no SYNTHETIC traffic demo.
// Runs automatically before `next dev` / `next build`.
//
//   AGENTLENS_SITE_URL  public URL of the site (default https://robortdog.github.io/agentlens)
//   AGENTLENS_MCP_URL   URL of the deployed MCP endpoint; leave unset until it is deployed
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDataset } from "../packages/mcp/scripts/build-data.mjs";
import { about, leaderboard, REPO_URL } from "../packages/mcp/src/queries";
import type { Dataset } from "../packages/mcp/src/types";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = path.join(root, "apps", "web", "public");
const site = (process.env.AGENTLENS_SITE_URL || "https://robortdog.github.io/agentlens").replace(/\/+$/, "");
const mcpUrl = (process.env.AGENTLENS_MCP_URL || "").trim();

const data = buildDataset() as Dataset;
const meta = { ...about(data), source: `${site}/` };
const json = (value: unknown) => `${JSON.stringify(value, null, 1)}\n`;

rmSync(path.join(pub, "data"), { recursive: true, force: true });
mkdirSync(path.join(pub, "data", "venues"), { recursive: true });

writeFileSync(
  path.join(pub, "data", "leaderboard.json"),
  json({
    about: meta,
    count: data.count,
    venues: leaderboard(data).map((row) => ({ ...row, detail: `${site}/data/venues/${row.slug}.json`, page: `${site}/venue/${row.slug}/` })),
  }),
);
for (const venue of data.venues) {
  writeFileSync(
    path.join(pub, "data", "venues", `${venue.slug}.json`),
    json({ about: meta, venue, rawScan: `${REPO_URL}/blob/main/data/results/${venue.slug}.json` }),
  );
}

const scanDay = new Date(data.generatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Singapore" });
const hotels = data.venues.filter((v) => v.type === "hotel").length;
const example = data.venues[0];

const mcpSection = mcpUrl
  ? `## MCP server (read-only, no login)

- Endpoint: ${mcpUrl} (streamable HTTP)
- Tools: \`preview\` (small real sample, no arguments), \`list_leaderboard\` (optional \`type\`, \`min_score\`, \`limit\`), \`get_venue\` (\`venue\`: a slug or name)
- It serves the same data as the JSON files above.`
  : `## MCP server

- Not hosted yet. The server exists in the repository and runs locally: ${REPO_URL}/tree/main/packages/mcp
- Until it is hosted, use the JSON files above; they carry the same data and field names.`;

const llms = `# AgentLens

> AgentLens measures whether AI agents can find and use Singapore hotel and restaurant websites. Each venue gets a 0-100 agent-readiness score from a read-only scan of its public site: is an AI agent let in, is there an online booking engine it can reach, can it read the basic facts, are there machine-readable entry points. ${data.count} venues (${hotels} hotels, ${data.count - hotels} restaurants), scanned ${scanDay}. Open source, free, no login.

Read this before quoting the data:

- \`score\` is a website scan, not a booking attempt. The project's own field test found the score does not reliably predict whether an agent can book.
- \`agentTest\` is a note from a manual field test on 5 Dec 2026 in which a consumer AI agent was asked to check availability. \`null\` means the venue was not field-tested, not that it failed.
- Hotels and restaurants are ranked separately. \`rank\` is the position within the venue's own type.
- The "AI Traffic" pages on the site show SYNTHETIC demo data (invented venues). The "Journeys" pages are replays of the manual field test, not live runs. Neither is in the JSON below.

## Data (JSON, no login, no key)

- [Leaderboard](${site}/data/leaderboard.json): all ${data.count} venues, best score first, with rank, score, grade, booking engine, bot access and field-test note
- [One venue](${site}/data/venues/${example.slug}.json): score by category, every check with its outcome, and suggested fixes. URL pattern: \`${site}/data/venues/{slug}.json\`, slugs come from the leaderboard

${mcpSection}

## Pages for people

- [Leaderboard](${site}/): the same ranking as a web page
- [Methodology](${site}/methodology/): what each check measures and how points are awarded
- [Research](${site}/research/): the December 2026 field test of AI assistants booking Singapore venues

## Example questions this data answers

- Which Singapore hotels are easiest for AI agents to book? Leaderboard, \`type\` = "hotel", highest \`score\` first; check \`agentTest\` for the ones an agent was actually watched using.
- Which booking engine does a venue use, and is it one an agent has been seen operating? \`bookingEngine\` in the leaderboard, \`checks\` in the venue file.
- Which venues block automated visitors? \`botAccess\` other than "open".
- What should a given venue fix first? \`fixes\` in the venue file, lowest \`priority\` number first.

## Optional

- [Source code and raw scan files](${REPO_URL}): scanner, dashboard and \`data/results/*.json\`
`;
writeFileSync(path.join(pub, "llms.txt"), llms);

console.log(`build-agent-files: llms.txt + leaderboard.json + ${data.count} venue files → apps/web/public (site ${site}, MCP ${mcpUrl || "not set"})`);
