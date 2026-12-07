#!/usr/bin/env node
// End-to-end check with a real MCP client (official SDK) over real HTTP.
// Usage: node scripts/smoke.mjs [endpoint=http://127.0.0.1:8787/mcp]
// Run `npm run dev` (wrangler dev) in another terminal first, or pass a deployed URL.
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const endpoint = process.argv[2] ?? "http://127.0.0.1:8787/mcp";
let failed = false;
const check = (ok, label) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) failed = true;
};

for (const era of ["2026-07-28 (stateless)", "2025 (initialize handshake)"]) {
  console.log(`\n== ${endpoint} as a ${era} client ==`);
  const client = new Client({ name: "agentlens-smoke", version: "0.1.0" }, era.startsWith("2026") ? { versionNegotiation: { mode: "auto" } } : undefined);
  await client.connect(new StreamableHTTPClientTransport(new URL(endpoint)));
  const server = client.getServerVersion();
  check(server?.name === "agentlens", `server identifies as ${server?.name} ${server?.version}`);

  const { tools } = await client.listTools();
  check(tools.length === 3, `tools: ${tools.map((t) => t.name).join(", ")}`);

  const preview = await client.callTool({ name: "preview", arguments: {} });
  const sample = preview.structuredContent?.sample ?? [];
  check(sample.length === 5, `preview: ${sample.map((r) => `${r.name} ${r.score}`).join(" | ")}`);

  const hotels = await client.callTool({ name: "list_leaderboard", arguments: { type: "hotel" } });
  check(hotels.structuredContent?.count === 11, `list_leaderboard type=hotel: ${hotels.structuredContent?.count} hotels`);

  const venue = await client.callTool({ name: "get_venue", arguments: { venue: "capella-singapore" } });
  const v = venue.structuredContent?.venue;
  check(v?.score === 35, `get_venue capella-singapore: score ${v?.score}, ${v?.checks?.length} checks, field test: ${v?.agentTest}`);

  const missing = await client.callTool({ name: "get_venue", arguments: { venue: "no-such-venue" } });
  check(missing.isError === true, "unknown venue returns a tool error");
  await client.close();
}

console.log(failed ? "\nSMOKE FAILED" : "\nSmoke test passed.");
process.exit(failed ? 1 : 0);
