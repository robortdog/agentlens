# Can an AI agent find and use AgentLens itself?

AgentLens measures whether AI agents can find and use hotel and restaurant websites. This folder turns the same question on AgentLens: if a stranger's AI agent is asked to use it, what happens?

A fresh agent that had never seen this project was given one task, **"Find out which Singapore hotels are easiest for AI agents to book, using AgentLens"**, three times: before a set of changes, after them on local copies, and after them on the live site. Every step it took was recorded.

- [baseline.md](baseline.md): before any change, against the live public web
- [after.md](after.md): after the changes, against local copies, before anything was published
- [live.md](live.md): after the changes were merged and the MCP server was deployed, against the live public web
- [search.md](search.md): why web search does not find the live site, what was changed on 8 Dec 2026, the steps only the owner can take, and the re-test due on 22 Dec 2026
- This page: the comparison, what still fails, and what it takes to list the server in the MCP Registry

All tests were run on 7 Dec 2026.

## The short version

**What the live test proves.** Given nothing but the product's name, the agent now gets a correct answer in about half the time and well under half the steps, and it gets it from the product: the site's own guide for agents (`llms.txt`), its published data, and the hosted MCP server, which the agent called successfully over the public internet. Before, it got there by digging through the GitHub repository's files and source code like a developer would.

**What it does not prove.** Web search still does not find the AgentLens site. In every run where the agent had to search, the first two searches found nothing and the third found only the GitHub repository. The improvement begins after that point: the repository's README now sends agents to the live entry points. Being found is unchanged.

**One more honest limit.** An agent that was handed the site address found the MCP server's address by itself and then chose not to use it, because the plain data files were easier for an agent with no MCP client. The MCP server pays off when a person connects it to their assistant; that case was tested locally and worked with no failed step.

## What was changed

| Change | What it is for | Live? |
|---|---|---|
| `llms.txt` at the site root | A short plain-text guide for AI agents: what AgentLens is, where the data is, what the numbers mean, example questions | [Yes](https://robortdog.github.io/agentlens/llms.txt) |
| `data/leaderboard.json` and `data/venues/<slug>.json` on the site | The scan results as plain data at fixed addresses, no login. Before, the data existed only inside web pages and in the GitHub repository | [Yes](https://robortdog.github.io/agentlens/data/leaderboard.json) |
| Links to both in every page's header and footer | So an agent that lands on any page can find them | Yes |
| An MCP server ([packages/mcp](../../packages/mcp)) | Lets an assistant query the data as a tool: `preview`, `list_leaderboard`, `get_venue`. Read-only, no login | Yes, at `https://agentlens-mcp.robortdog.workers.dev/mcp` on the Cloudflare Workers free tier |
| A "For AI agents" section in the main README | The baseline showed agents reach the GitHub repository first, so the pointer belongs there too | Yes |

Only real scan data is exposed. The traffic analytics demo is synthetic and is left out of the JSON files and the MCP server; an automated test fails if it ever appears. The agent-journey pages are replays of a manual test, not recorded live runs, so they are left out too.

## Baseline, local re-test, live re-test

The baseline and the live re-test are the fair pair: same prompt word for word, same tools, both on the public web, and in both the agent had to find AgentLens by itself.

| | Baseline (live web, before) | Local re-test (local copies) | Live re-test (live web, after) |
|---|---|---|---|
| Did the agent have to find AgentLens by itself | Yes | **No, it was given the local address** | Yes |
| Time to a correct answer | 125 s | 62 s | 60 s |
| Steps (tool calls) | 34 | 20 | 14 |
| Steps that failed | 7 | 11 | 2 |
| Web searches before AgentLens appeared | 3 | not tested | 3 |
| What search found | The GitHub repository only | nothing (one search) | The GitHub repository only |
| Where the data came from | GitHub raw files, found by listing the repository | The site's `llms.txt` and JSON | The site's `llms.txt` and JSON, reached through the README |
| Called the MCP server | Not possible, none existed | Yes, by curl, local server | Yes, by curl, hosted server |
| Had to read source code to understand the score | Yes | No | No |
| Material read to get there | about 148,000 characters | about 105,000 | about 77,000 |

Nearly all failed steps in every column are the test harness refusing a shell command the agent wrote, not AgentLens failing. They are noise in the step counts, and the counts should be read with that in mind.

Two further runs gave the agent a head start, to test one thing each:

| | Local, MCP server connected | Live, site address given |
|---|---|---|
| What it tests | A user who has added the MCP server to their assistant | Whether an agent on the site finds the entry points by itself |
| Time | 29 s | 41 s |
| Steps | 13, none failed | 7, one refused by the harness |
| Result | Answered from the three MCP tools alone | Went straight to `llms.txt` and the JSON. Saw the MCP address in `llms.txt` and did not call it |

The first baseline run (search and fetch only, no curl) took 86 s and 12 steps, but covered less; see [baseline.md](baseline.md). Every figure here is one run, so treat the times as an indication. The clearer difference is in what the agent had to do.

### Steps that failed or needed guessing before, and work now on the live site

| Step | Before | Now, live |
|---|---|---|
| Learn what AgentLens is and what the score means | Read a 37,000-character README and a TypeScript source file | One 2,900-character `llms.txt`; the same explanation also comes with every JSON file and MCP response |
| Find where the data is | Downloaded the repository's whole file listing and guessed which files mattered | The README points to `llms.txt`, which gives the address of the ranking and the address pattern for each venue |
| Get the hotel ranking | Raw file in the GitHub repository, found by guessing | One download from the site, or one MCP call |
| Get one hotel's details | 15,000-character raw scan file per hotel | About 6,000 characters per hotel with only the fields that matter |
| Call AgentLens as a service | Not possible. The agent searched for an MCP server and found unrelated ones | The agent wrote a plain `curl` request to the hosted MCP server from what `llms.txt` told it, and it worked first time |
| Use it as a tool inside an assistant | Not possible | Works with a real MCP client. Proven locally with Claude Code (13 calls, none failed) and on the hosted server with the official client library. Not yet tried as a stranger-agent run on the hosted server |
| Know which data is real | Had to notice the "replay" and "synthetic" notes scattered through the README | Stated in `llms.txt` and in every response; synthetic data is not served at all |
| Read the Research page | Worked through web fetch | Works through web fetch. It failed in the local re-test only because web fetch cannot reach a local address |

### What still fails

1. **Web search does not find AgentLens.** Unchanged, and now measured three times. The live site has never appeared in a search result in any run; the GitHub repository appears on the third try. Other products with the same or a similar name turn up (`agentkitai.github.io/agentlens`, `agent-lens.ai`). An agent that gives up after two searches never reaches AgentLens at all. The cause and the fix are in [search.md](search.md): no search engine had indexed the site. Not yet shown to be solved.
2. **Agents still arrive through GitHub, not the site.** The live improvement depends on the agent reading the README and following its pointer. That worked in the one live run. An agent that reads only the repository's raw data files, as the baseline agent did, would still bypass the product.
3. **An agent without an MCP client has little reason to use the MCP server.** Given the site address, the agent found the endpoint and skipped it in favour of the JSON files. That is sensible behaviour, and it means the JSON files are doing most of the work for stranger agents.
4. **`llms.txt` is not at the very top of the domain.** The site lives at `robortdog.github.io/agentlens/`, so the file is at `/agentlens/llms.txt`. Both live agents found it, one through the README and one from the site address it was given, so this did not bite. An agent that only checks `robortdog.github.io/llms.txt` would still miss it.
5. **The data has loose ends that agents keep noticing.** On the Research page, Cloudflare's scan of Marina Bay Sands appears as "Scan failed" not far from AgentLens's own score of 77, and one agent read that as a contradiction it could not resolve. The same hotel is recorded as open to bots next to a note saying it "Blocks automated scanners". Capella's two different scores (35 from AgentLens, 38 from Cloudflare) sit close enough to be misread. The dashboard shows "agents reached availability" for the top three hotels although no agent was run against them. None of this was touched here.
6. **The MCP server makes an agent ask eleven times for one table.** The ranking does not include each hotel's four category scores, so an agent that wants them fetches every hotel separately.
7. **The test itself has limits.** One run per case, one AI model (Claude), one question, all on one day. The live site was an hour old when it was tested, so search engines had had no time to notice the new files.

### What I would do next

1. Work on being found, since it is now the one step that clearly fails: add a `sitemap.xml`, submit the site to search engines, link the site from more places than the README, and give the project a more distinctive description. Re-test in a few weeks, once search engines have had time.
2. Re-test with other assistants (ChatGPT, Gemini, Perplexity), not Claude alone, and repeat each case several times.
3. List the MCP server in the MCP Registry (below), which gives assistants a second way to find it that does not depend on web search.
4. Run the stranger test with the hosted MCP server connected to an assistant, to match the local run.
5. Put the category scores in the leaderboard rows, so the common question takes two MCP calls, not thirteen.
6. Fix the data loose ends in item 5 above.

## Listing in the MCP Registry

Research only. **Nothing has been submitted.** Sources were read on 7 Dec 2026; the Registry describes itself as "in preview", with breaking changes still possible.

**The claim to check:** that a recent version of the Registry requires a valid HTTPS website and a remote endpoint.

**What the official source says:** not both. A change merged on 6 Dec 2026 requires each published version to provide **at least one** of three things: a package, a remote endpoint, or an HTTPS website address. In its own words: "Require each published version and full edit to provide at least one package, a remote endpoint, or an HTTPS website URL … A repository link alone is insufficient." ([registry pull request #1954](https://github.com/modelcontextprotocol/registry/pull/1954), shipped in [release v1.8.23](https://github.com/modelcontextprotocol/registry/releases/tag/v1.8.23); the rule is written up in [Official Registry Requirements](https://github.com/modelcontextprotocol/registry/blob/main/docs/reference/server-json/official-registry-requirements.md#installation-or-connection-information).) The website option exists for servers that need manual setup; its check is on the address format.

One caution: the v1.8.23 notes also say "Promote registry v1.8.22 to production", so on 7 Dec the new rule may have been released but not yet switched on for the public Registry. AgentLens meets it either way, with both a remote endpoint and an HTTPS website.

**What listing a remote server takes** (from [Publishing Remote Servers](https://modelcontextprotocol.io/registry/remote-servers) and the [publishing quickstart](https://modelcontextprotocol.io/registry/quickstart)), and where AgentLens stands now that the server is hosted:

| Requirement | AgentLens on 7 Dec 2026 |
|---|---|
| At least one of: a package, a remote endpoint, an HTTPS website | Met twice over: remote endpoint and website |
| The server "MUST be publicly accessible at its specified URL" | Met. A real MCP client reached `https://agentlens-mcp.robortdog.workers.dev/mcp` from the public internet |
| Transport should be Streamable HTTP (the older SSE transport is deprecated) | Met |
| A `server.json` file with a `remotes` entry. Required fields are `name`, `description` and `version`; the description is limited to 100 characters | Ready, below. The description is 77 characters |
| No package needed: "A server with only `remotes` does not need a `packages` entry" | So nothing has to be published to npm |
| Proof that you own the name. With GitHub sign-in the name must start with `io.github.<username>/` | Needs the owner: sign in as `robortdog` when publishing |
| Publish with the official `mcp-publisher` tool: `mcp-publisher login github`, then `mcp-publisher publish` | Not done. Owner's decision |

So every requirement that can be met in advance is met. What remains is the act of publishing, which needs the owner's GitHub sign-in.

Worth knowing before publishing:

- The Registry checks that you own the **name**, not the address the server runs at.
- A published version cannot be edited; changes need a new version number. A listing can be marked deleted, which hides it, but "server metadata is never permanently removed" ([FAQ](https://modelcontextprotocol.io/registry/faq)).
- Private or internal servers are not accepted. AgentLens is public and read-only, so this does not apply.

**Exactly what a submission would send.** This `server.json`, under the name `io.github.robortdog/agentlens`, and nothing else:

```json
{
  "$schema": "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
  "name": "io.github.robortdog/agentlens",
  "title": "AgentLens",
  "description": "Read-only agent-readiness scores for Singapore hotel and restaurant websites.",
  "version": "0.1.0",
  "websiteUrl": "https://robortdog.github.io/agentlens/",
  "repository": { "url": "https://github.com/robortdog/agentlens", "source": "github" },
  "remotes": [{ "type": "streamable-http", "url": "https://agentlens-mcp.robortdog.workers.dev/mcp" }]
}
```

## Reproduce

```bash
npm install
npm run mcp:smoke -- https://agentlens-mcp.robortdog.workers.dev/mcp   # real MCP client against the hosted server

npm run build -w @agentlens/web && npm run serve     # local site with llms.txt and JSON at http://localhost:4321
npm run mcp:dev                                      # local MCP server at http://127.0.0.1:8787/mcp
```

To make a local `llms.txt` point at local servers, as in the local re-test, build with `AGENTLENS_SITE_URL=http://localhost:4321 AGENTLENS_MCP_URL=http://localhost:8787/mcp`.

The stranger agent was a headless Claude Code session started in an empty folder: `claude -p "<the goal>" --setting-sources "" --strict-mcp-config --disable-slash-commands --no-session-persistence --output-format stream-json --verbose`, with its tools limited to web search, web fetch and curl (or, for the MCP-connected run, to the AgentLens server alone).
