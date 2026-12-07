// Drives the Worker's own fetch handler with a real MCP client (the official SDK), in-process: no port, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import worker from "../src/index";

const ENDPOINT = "http://agentlens.test/mcp";
const resultsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "data", "results");
const published = JSON.parse(readFileSync(path.join(resultsDir, "index.json"), "utf8")) as {
  count: number;
  leaderboard: { slug: string; name: string; type: string; score: number; grade: string }[];
};

type Mode = "auto" | "legacy";

async function connect(mode: Mode = "auto"): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(ENDPOINT), {
    fetch: (url, init) => worker.fetch(new Request(url, init)),
  });
  const client = new Client({ name: "agentlens-test", version: "0.0.0" }, mode === "auto" ? { versionNegotiation: { mode: "auto" } } : undefined);
  await client.connect(transport);
  return client;
}

type Row = { rank: number; slug: string; name: string; type: string; score: number; grade: string; agentTest: string | null };
type About = { dataKind: string; venuesScanned: number; notIncluded: string };

test("lists exactly three tools, all marked read-only", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["get_venue", "list_leaderboard", "preview"]);
  for (const t of tools) {
    assert.equal(t.annotations?.readOnlyHint, true, `${t.name} must be read-only`);
    assert.ok(t.description && t.description.length > 40, `${t.name} needs a real description`);
  }
  await client.close();
});

test("the server says what it is at connect time", async () => {
  const client = await connect();
  assert.equal(client.getServerVersion()?.name, "agentlens");
  assert.match(client.getInstructions() ?? "", /read-only/);
  await client.close();
});

test("preview needs no arguments and returns real leaderboard rows", async () => {
  const client = await connect();
  const res = await client.callTool({ name: "preview", arguments: {} });
  assert.notEqual(res.isError, true);
  const out = res.structuredContent as { about: About; sample: Row[] };
  assert.equal(out.about.dataKind, "real");
  assert.equal(out.about.venuesScanned, published.count);
  assert.equal(out.sample.length, 5);
  assert.deepEqual(out.sample.map((r) => r.type), ["hotel", "hotel", "hotel", "restaurant", "restaurant"]);
  for (const row of out.sample) {
    const source = published.leaderboard.find((p) => p.slug === row.slug);
    assert.ok(source, `${row.slug} is in data/results/index.json`);
    assert.equal(row.score, source.score);
    assert.equal(row.grade, source.grade);
    assert.equal(row.name, source.name);
  }
  await client.close();
});

test("list_leaderboard returns every scanned venue with the published scores", async () => {
  const client = await connect();
  const res = await client.callTool({ name: "list_leaderboard", arguments: {} });
  const out = res.structuredContent as { count: number; venues: Row[] };
  assert.equal(out.count, published.count);
  assert.deepEqual(
    Object.fromEntries(out.venues.map((v) => [v.slug, v.score])),
    Object.fromEntries(published.leaderboard.map((v) => [v.slug, v.score])),
  );
  const scores = out.venues.map((v) => v.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a), "best score first");
  await client.close();
});

test("list_leaderboard filters by type, minimum score and limit", async () => {
  const client = await connect();
  const hotels = (await client.callTool({ name: "list_leaderboard", arguments: { type: "hotel" } })).structuredContent as { venues: Row[] };
  assert.equal(hotels.venues.length, published.leaderboard.filter((v) => v.type === "hotel").length);
  assert.ok(hotels.venues.every((v) => v.type === "hotel"));
  assert.deepEqual(hotels.venues.map((v) => v.rank), hotels.venues.map((_, i) => i + 1));
  assert.equal(hotels.venues[0].slug, "goodwood-park-hotel");

  const strong = (await client.callTool({ name: "list_leaderboard", arguments: { min_score: 80, limit: 2 } })).structuredContent as { venues: Row[] };
  assert.equal(strong.venues.length, 2);
  assert.ok(strong.venues.every((v) => v.score >= 80));
  await client.close();
});

test("get_venue returns the checks and fixes for a slug, and accepts a name", async () => {
  const client = await connect();
  const bySlug = (await client.callTool({ name: "get_venue", arguments: { venue: "marina-bay-sands" } })).structuredContent as {
    venue: { slug: string; score: number; checks: { points: number }[]; fixes: unknown[]; scoreByCategory: Record<string, { points: number }> };
  };
  assert.equal(bySlug.venue.slug, "marina-bay-sands");
  assert.equal(bySlug.venue.score, 77);
  assert.ok(bySlug.venue.checks.length > 5);
  assert.equal(bySlug.venue.checks.reduce((n, c) => n + c.points, 0), bySlug.venue.score, "check points add up to the score");
  assert.ok(bySlug.venue.fixes.length > 0);

  const byName = (await client.callTool({ name: "get_venue", arguments: { venue: "Fullerton" } })).structuredContent as { venue: { slug: string } };
  assert.equal(byName.venue.slug, "fullerton-hotel");
  await client.close();
});

test("an unknown venue is a tool error that lists the valid slugs", async () => {
  const client = await connect();
  const res = await client.callTool({ name: "get_venue", arguments: { venue: "ritz-paris" } });
  assert.equal(res.isError, true);
  const text = (res.content as { type: string; text: string }[])[0].text;
  assert.match(text, /goodwood-park-hotel/);
  await client.close();
});

test("invalid arguments are rejected before the handler runs", async () => {
  const client = await connect();
  const res = await client.callTool({ name: "list_leaderboard", arguments: { type: "spa" } });
  assert.equal(res.isError, true);
  await client.close();
});

test("no response carries the synthetic Phase 3 traffic data", async () => {
  const client = await connect();
  const all = [
    await client.callTool({ name: "preview", arguments: {} }),
    await client.callTool({ name: "list_leaderboard", arguments: {} }),
    ...(await Promise.all(published.leaderboard.map((v) => client.callTool({ name: "get_venue", arguments: { venue: v.slug } })))),
  ];
  for (const res of all) {
    const text = JSON.stringify(res.structuredContent);
    assert.doesNotMatch(text, /harbourview|tanjong-table|Tanjong Table/i, "synthetic demo venues must not appear");
    assert.equal((res.structuredContent as { about: About }).about.dataKind, "real");
    assert.match((res.structuredContent as { about: About }).about.notIncluded, /synthetic/);
  }
  await client.close();
});

test("a 2025-era client (initialize handshake) is served by the same endpoint", async () => {
  const client = await connect("legacy");
  const res = await client.callTool({ name: "preview", arguments: {} });
  assert.equal((res.structuredContent as { sample: Row[] }).sample.length, 5);
  await client.close();
});

test("plain HTTP, current spec: one POST with the 2026-07-28 headers and _meta returns a JSON body", async () => {
  const res = await worker.fetch(
    new Request(ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": "tools/call",
        "mcp-name": "preview",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "preview",
          arguments: {},
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": { name: "curl", version: "0" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    }),
  );
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /application\/json/);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  const body = (await res.json()) as { result: { resultType: string; structuredContent: { sample: Row[] } } };
  assert.equal(body.result.resultType, "complete");
  assert.equal(body.result.structuredContent.sample[0].slug, "goodwood-park-hotel");
});

test("plain HTTP, minimal: a bare JSON-RPC POST with no handshake still works (one SSE data line)", async () => {
  const res = await worker.fetch(
    new Request(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_leaderboard", arguments: { type: "hotel", limit: 1 } } }),
    }),
  );
  assert.equal(res.status, 200);
  const data = (await res.text()).split("\n").find((l) => l.startsWith("data: "));
  assert.ok(data, "response carries a data: line");
  const body = JSON.parse(data.slice(6)) as { result: { structuredContent: { venues: Row[] } } };
  assert.equal(body.result.structuredContent.venues[0].slug, "goodwood-park-hotel");
});

test("GET / describes the server; unknown paths are 404; OPTIONS answers CORS preflight", async () => {
  const home = await worker.fetch(new Request("http://agentlens.test/"));
  assert.equal(home.status, 200);
  const text = await home.text();
  assert.match(text, /http:\/\/agentlens\.test\/mcp/);
  assert.match(text, /preview, list_leaderboard, get_venue/);

  assert.equal((await worker.fetch(new Request("http://agentlens.test/nope"))).status, 404);

  const preflight = await worker.fetch(new Request(ENDPOINT, { method: "OPTIONS" }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
});
