# Can an AI agent find and use AgentLens itself?

AgentLens measures whether AI agents can find and use hotel and restaurant websites. This folder turns the same question on AgentLens: if a stranger's AI agent is asked to use it, what happens?

A fresh agent that had never seen this project was given one task, **"Find out which Singapore hotels are easiest for AI agents to book, using AgentLens"**, before and after a set of changes. Every step it took was recorded.

- [baseline.md](baseline.md): the test before any change, against the live public web
- [after.md](after.md): the same test after the changes, against local copies
- This page: the comparison, what still fails, and what it takes to list the server in the MCP Registry

All tests were run on 7 Dec 2026.

## The short version

Before the changes the agent did reach a correct answer, but not through the product. It found the GitHub repository on its third search and dug through raw files and source code like a developer would. The website gave it nothing a program could read.

After the changes the website tells an agent, in one short file, what AgentLens is and where the data is. The agent went from that file to the full ranking in two steps. With the new MCP server connected, it answered in 29 seconds with no failed step.

**Two limits on that result.** The "after" test ran against copies on the test machine, because nothing here is live until this pull request is merged and the MCP server is deployed. And the changes do not help an agent find AgentLens through web search. That was the weakest step before, and it is unchanged.

## What was changed

| Change | What it is for |
|---|---|
| `llms.txt` at the site root | A short plain-text guide for AI agents: what AgentLens is, where the data is, what the numbers mean, example questions |
| `data/leaderboard.json` and `data/venues/<slug>.json` on the site | The scan results as plain data at fixed addresses, no login. Before, the data existed only inside web pages and in the GitHub repository |
| Links to both in every page's header and footer | So an agent that lands on any page can find them |
| An MCP server ([packages/mcp](../../packages/mcp)) | Lets an assistant query the data as a tool: `preview`, `list_leaderboard`, `get_venue`. Read-only, no login. Built for the Cloudflare Workers free tier. **Not deployed yet** |
| A "For AI agents" section in the main README | The baseline showed agents reach the GitHub repository first, so the pointer belongs there too |

Only real scan data is exposed. The traffic analytics demo is synthetic and is left out of the JSON files and the MCP server; an automated test fails if it ever appears. The agent-journey pages are replays of a manual test, not recorded live runs, so they are left out too.

## Before and after

| | Before, live web, search + fetch + curl | After, local copy, same tools | After, local copy, MCP server connected |
|---|---|---|---|
| Time to a correct answer | 125 s | 62 s | 29 s |
| Steps (tool calls) | 34 | 20 | 13 |
| Where the data came from | GitHub raw files, found by listing the repository | The site's own `llms.txt` and JSON | The MCP server's three tools |
| Had to read source code to understand the score | Yes | No | No |
| Material read to get there | about 148,000 characters | about 105,000 | about 69,000 |
| Did the agent have to find AgentLens by itself | Yes, by web search | **No, it was given the address of the local copy** | **No, the server was connected for it** |

The first baseline run (search and fetch only, no curl) took 86 s and 12 steps, but covered less: it read the detail for 2 of 11 hotels and never saw raw data, only summaries. Both baseline runs are in [baseline.md](baseline.md).

The times are one run each, so treat them as an indication. The clearer difference is in what the agent had to do.

### Steps that failed or needed guessing before, and work now

| Step | Before | After |
|---|---|---|
| Learn what AgentLens is and what the score means | Read a 37,000-character README and a TypeScript source file | One 2,800-character `llms.txt`; the same explanation also comes with every JSON file and MCP response |
| Find where the data is | Downloaded the repository's whole file listing and guessed which files mattered | `llms.txt` gives the address of the ranking and the address pattern for each venue |
| Get the hotel ranking | Raw file in the GitHub repository, found by guessing | One download from the site, or one MCP call (`list_leaderboard`, type hotel) |
| Get one hotel's details | 15,000-character raw scan file per hotel | About 6,000 characters per hotel with only the fields that matter, from the site or `get_venue` |
| Use AgentLens as a tool from an assistant | Not possible. The agent searched for an MCP server and found unrelated ones | Works locally with a real MCP client: 13 calls, none failed |
| Call it with no special client | Not possible | The agent wrote a plain `curl` request to the MCP server from what `llms.txt` told it, and it worked first time |
| Know which data is real | Had to notice the "replay" and "synthetic" notes scattered through the README | Stated in `llms.txt` and in every response; synthetic data is not served at all |

### What still fails

1. **Web search does not find AgentLens.** In the baseline, two of every four searches returned nothing about it, and the live site never appeared in any result, only the GitHub repository. An unrelated project also called AgentLens showed up. The after-test agent searched once, found nothing, and said so. Nothing in this pull request changes that.
2. **None of it is live yet.** `llms.txt` and the JSON files appear on the public site when this pull request is merged. The MCP server has no public address until the owner deploys it. Until then `llms.txt` says the server is not hosted.
3. **`llms.txt` is not at the very top of the domain.** The site lives at `robortdog.github.io/agentlens/`, so the file is at `/agentlens/llms.txt`. An agent that only checks `robortdog.github.io/llms.txt` will miss it. The local test served the site at the root, so it did not exercise this. The links in each page's header and footer are there to cover it, but that is untested on the live site.
4. **The Research and Methodology pages are still web pages only.** The after-test agent downloaded them and could not turn the HTML into text, so it skipped them.
5. **The data has loose ends that every agent noticed.** Marina Bay Sands is recorded as open to bots next to a note saying it "Blocks automated scanners". The dashboard shows "agents reached availability" for the top three hotels although no agent was run against them. These are content problems, and were not touched here.
6. **The MCP server makes the agent ask eleven times for one table.** The ranking does not include each hotel's four category scores, so the agent fetched every hotel separately.
7. **The test itself has limits.** One run per case, one AI model (Claude), one question. The test harness refused many of the agent's shell commands in both the before and after runs, which added noise to the step counts. The after-test agent was told where the local copy was.

### What I would do next

1. Merge, then run the stranger test again against the live site. That is the first test where "after" is a fair match for "before".
2. Deploy the MCP server (one command, see [packages/mcp](../../packages/mcp#deploy)), set the `AGENTLENS_MCP_URL` repository variable so `llms.txt` lists it, and list it in the MCP Registry (below).
3. Work on being found: add a `sitemap.xml`, submit the site to search engines, and give the project a more distinctive description, since the name is shared with another tool. Then re-test with search-only agents, including ChatGPT and Gemini rather than Claude alone.
4. Put the category scores in the leaderboard rows, so the common question takes two MCP calls, not thirteen.
5. Publish the Research and Methodology pages as plain text as well.
6. Fix the two data loose ends in item 5 above.

## Listing in the MCP Registry

Research only. **Nothing was submitted.** Sources were read on 7 Dec 2026; the Registry describes itself as "in preview", with breaking changes still possible.

**The claim to check:** that a recent version of the Registry requires a valid HTTPS website and a remote endpoint.

**What the official source says:** not both. A change merged on 6 Dec 2026 requires each published version to provide **at least one** of three things: a package, a remote endpoint, or an HTTPS website address. In its own words: "Require each published version and full edit to provide at least one package, a remote endpoint, or an HTTPS website URL … A repository link alone is insufficient." ([registry pull request #1954](https://github.com/modelcontextprotocol/registry/pull/1954), shipped in [release v1.8.23](https://github.com/modelcontextprotocol/registry/releases/tag/v1.8.23); the rule is written up in [Official Registry Requirements](https://github.com/modelcontextprotocol/registry/blob/main/docs/reference/server-json/official-registry-requirements.md#installation-or-connection-information).) The website option exists for servers that need manual setup; its check is on the address format.

One caution: the v1.8.23 notes also say "Promote registry v1.8.22 to production", so on 7 Dec the new rule may have been released but not yet switched on for the public Registry. Plan as if it is in force.

For AgentLens the rule is met by the remote endpoint alone, once the server is deployed.

**What listing a remote server takes** (from [Publishing Remote Servers](https://modelcontextprotocol.io/registry/remote-servers) and the [publishing quickstart](https://modelcontextprotocol.io/registry/quickstart)):

| Requirement | For AgentLens |
|---|---|
| The server "MUST be publicly accessible at its specified URL" | Not met yet. Needs the Cloudflare deploy |
| Transport should be Streamable HTTP (the older SSE transport is deprecated) | Met |
| A `server.json` file with a `remotes` entry. Required fields are `name`, `description` and `version`; the description is limited to 100 characters | Draft below |
| No package needed: "A server with only `remotes` does not need a `packages` entry" | So nothing has to be published to npm |
| Proof that you own the name. With GitHub sign-in the name must start with `io.github.<username>/` | `io.github.robortdog/agentlens`, signing in as `robortdog` |
| Publish with the official `mcp-publisher` tool: `mcp-publisher login github`, then `mcp-publisher publish` | Owner's step |

Worth knowing before publishing:

- The Registry checks that you own the **name**, not the address the server runs at.
- A published version cannot be edited; changes need a new version number. A listing can be marked deleted, which hides it, but "server metadata is never permanently removed" ([FAQ](https://modelcontextprotocol.io/registry/faq)).
- Private or internal servers are not accepted. AgentLens is public and read-only, so this does not apply.

Draft `server.json`, with the address left as a placeholder until the server is deployed:

```json
{
  "$schema": "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
  "name": "io.github.robortdog/agentlens",
  "title": "AgentLens",
  "description": "Read-only agent-readiness scores for Singapore hotel and restaurant websites.",
  "version": "0.1.0",
  "websiteUrl": "https://robortdog.github.io/agentlens/",
  "repository": { "url": "https://github.com/robortdog/agentlens", "source": "github" },
  "remotes": [{ "type": "streamable-http", "url": "https://agentlens-mcp.<your-subdomain>.workers.dev/mcp" }]
}
```

## Reproduce

```bash
npm install
npm run build -w @agentlens/web && npm run serve     # site with llms.txt and JSON at http://localhost:4321
npm run mcp:dev                                      # MCP server at http://127.0.0.1:8787/mcp
npm run mcp:smoke                                    # real MCP client against it
```

To make the local `llms.txt` point at the local servers, as in the after-test, build with `AGENTLENS_SITE_URL=http://localhost:4321 AGENTLENS_MCP_URL=http://localhost:8787/mcp`.

The stranger agent was a headless Claude Code session started in an empty folder: `claude -p "<the goal>" --setting-sources "" --strict-mcp-config --disable-slash-commands --no-session-persistence --output-format stream-json --verbose`, with its tools limited to web search, web fetch and curl (or, for the MCP run, to the AgentLens server alone).
