// Cloudflare Worker entry: a read-only MCP server over streamable HTTP, no login, no state.
//   POST /mcp   MCP endpoint (2026-07-28 stateless protocol; 2025-era clients are served too)
//   GET  /      plain-text description for a person or agent that opens the URL
import { createMcpHandler } from "@modelcontextprotocol/server";
import { DATA } from "./data.generated";
import { REPO_URL, SITE_URL } from "./queries";
import { createServer, SERVER_INFO } from "./server";

// 'json': requests in the current (2026-07-28) protocol get one plain JSON body, never an event stream.
// Bare 2025-style POSTs are still answered, as a single SSE "data:" line.
const mcp = createMcpHandler(() => createServer(DATA), { responseMode: "json" });

// Public read-only data and no credentials, so any origin may call it (browser-based MCP clients need this).
const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "*",
  "access-control-expose-headers": "*",
  "access-control-max-age": "86400",
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function info(origin: string): string {
  return [
    `AgentLens MCP server (v${SERVER_INFO.version}): read-only, no login.`,
    "",
    "AgentLens measures whether AI agents can find and use Singapore hotel and restaurant websites.",
    `This server answers from a real scan of ${DATA.count} venues finished ${DATA.generatedAt}.`,
    "",
    `MCP endpoint (streamable HTTP): ${origin}/mcp`,
    "Tools: preview, list_leaderboard, get_venue",
    "",
    "Try it without an MCP client (the reply is one \"data: {...}\" line of JSON):",
    `  curl -s -X POST ${origin}/mcp -H "content-type: application/json" -H "accept: application/json, text/event-stream" \\`,
    `    -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"preview","arguments":{}}}'`,
    "",
    `Dashboard: ${SITE_URL}`,
    `Agent guide: ${SITE_URL}llms.txt`,
    `Source: ${REPO_URL}`,
    "",
  ].join("\n");
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (url.pathname === "/mcp") return withCors(await mcp.fetch(request));
    if (url.pathname === "/" && request.method === "GET") {
      return withCors(new Response(info(url.origin), { headers: { "content-type": "text/plain; charset=utf-8" } }));
    }
    return withCors(new Response(`Not found. The MCP endpoint is ${url.origin}/mcp\n`, { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } }));
  },
};
