# @agentlens/mcp

A small, read-only [MCP](https://modelcontextprotocol.io) server that lets an AI agent query the AgentLens Singapore scan data directly. Streamable HTTP transport, no login, built to run on the Cloudflare Workers free tier (no bindings, no storage, no secrets).

**Status: hosted** at `https://agentlens-mcp.robortdog.workers.dev/mcp` since 7 Dec 2026, deployed by the repository owner. Opening https://agentlens-mcp.robortdog.workers.dev/ in a browser shows a plain-text description.

## Tools

| Tool | Arguments | Returns |
|---|---|---|
| `preview` | none | A small real sample (top 3 hotels, top 2 restaurants) and an explanation of every field. The place to start. |
| `list_leaderboard` | `type` (`hotel` or `restaurant`), `min_score`, `limit`, all optional | The ranking, best score first. |
| `get_venue` | `venue`: a slug such as `marina-bay-sands`, or a name | One venue's score by category, every check with its outcome, the field-test note and suggested fixes. |

All three are marked read-only. Every result carries an `about` block that says what the numbers mean, so an agent that sees a single response still has the caveats.

## What data it serves

- **Served:** the Phase 1 scan results in [`data/results`](../../data/results), 21 real Singapore venues scanned on 6 Dec 2026, plus the note from the manual field test for the venues that had one.
- **Not served:** the Phase 3 traffic analytics demo, which is **synthetic**. A test fails if either synthetic venue ever appears in a response.
- **Not served:** the Phase 2 journey traces. They are replays that reconstruct the manual field test, not recorded live runs, so they stay out. The field-test outcome itself is in each venue's `agentTest` field.

The data is bundled into the Worker at build time by `scripts/build-data.mjs`, so the server makes no outbound requests.

## Run it locally

```bash
npm install                 # once, at the repository root
npm run mcp:dev             # wrangler dev, serves http://127.0.0.1:8787/mcp
```

In another terminal:

```bash
npm run mcp:smoke           # a real MCP client (official SDK) lists the tools and calls each one, in both protocol eras
npm run mcp:smoke -- https://your-deployed-url/mcp   # same check against a deployed endpoint
```

Or by hand, with no MCP client at all:

```bash
curl -s -X POST http://127.0.0.1:8787/mcp \
  -H "content-type: application/json" -H "accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"preview","arguments":{}}}'
```

`GET http://127.0.0.1:8787/` returns a plain-text description of the server.

To connect Claude Code to the local server: `claude mcp add --transport http agentlens http://127.0.0.1:8787/mcp`.

## Tests

```bash
npm test -w @agentlens/mcp
```

The tests drive the Worker's own `fetch` handler in-process with the official MCP client: tool listing, each tool against the published scores, argument validation, the unknown-venue error, the no-synthetic-data rule, a 2025-era client, and plain HTTP requests.

## Protocol notes

Written against the MCP specification revision **2026-07-28** and `@modelcontextprotocol/server` 2.4, checked in December 2026.

- 2026-07-28 made MCP stateless: no `initialize` handshake and no session id. Each request carries its protocol version. That suits a Worker, which keeps nothing between requests.
- The SDK's `createMcpHandler` also answers clients that still speak the 2025 revisions, on the same `/mcp` URL. Both paths are tested.
- Requests in the current protocol get one plain JSON body. A bare 2025-style POST (like the curl above) is answered as a single `data: {...}` line.
- Any web origin may call the server. It holds only public data and takes no credentials.

## Deploy

Deploys are done by hand by the repository owner; no workflow in this repository deploys the Worker. To deploy again after the scan data or the code changes:

```bash
npx wrangler login          # opens a browser; a free Cloudflare account is enough
npm run mcp:deploy          # prints the URL: https://agentlens-mcp.robortdog.workers.dev
```

Then:

1. Check it: `npm run mcp:smoke -- https://agentlens-mcp.robortdog.workers.dev/mcp`
2. The website reads the endpoint from the repository's Actions **variable** `AGENTLENS_MCP_URL` (Settings, Secrets and variables, Actions, Variables), which is set to the URL above. If the address ever changes, update the variable and re-run the Pages workflow so `llms.txt` follows.

The server is not listed in the MCP Registry. For what a listing takes, see [docs/agent-discoverability](../../docs/agent-discoverability/README.md#listing-in-the-mcp-registry).
