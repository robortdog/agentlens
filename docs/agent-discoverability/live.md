# Live re-test: the same test against the public site and the hosted MCP server

**Date:** 7 Dec 2026, about an hour after the changes were merged and the MCP server was deployed.
**Tested against:** the live public web only. No local copies, no local addresses.

- Website: https://robortdog.github.io/agentlens/ (with `llms.txt` and the JSON files now published)
- MCP server: `https://agentlens-mcp.robortdog.workers.dev/mcp` (Cloudflare Workers)

## Before the test: is the hosted server really reachable?

Yes. A real MCP client (the official SDK, `npm run mcp:smoke`) connected to the public address from the test machine, listed the three tools and called each one, once as a current-protocol client and once as a 2025-era client. All twelve checks passed. The live `llms.txt` was then rebuilt so that it names the endpoint.

## How the test was run

Same setup as the [baseline](baseline.md): a fresh headless Claude Code session (Claude Opus 5.5) in an empty folder, with settings, memory, skills and MCP servers switched off, no access to this repository's checkout, and web search, web fetch and curl as its only tools. Two runs.

| | Run 1: nothing given | Run 2: site address given |
|---|---|---|
| What the agent was told | The baseline prompt, word for word. No address of any kind | The same prompt plus one sentence: "Its website is https://robortdog.github.io/agentlens/". The MCP address was not given |
| What it tests | The whole path: find AgentLens, then use it | Whether an agent that lands on the site finds and uses the entry points by itself |
| Time | 60 s | 41 s |
| Tool calls | 14 | 7 |
| Calls that failed | 2, both the test harness refusing a shell command | 1, the same kind |
| Web searches | 3 | 0 |
| Got a correct answer | Yes | Yes |
| Used `llms.txt` and the site's JSON | Yes | Yes |
| Used the hosted MCP server | **Yes**, with a plain curl request | **No.** It saw the endpoint and chose not to call it |

## Run 1: nothing given

This is the run that matches the baseline exactly.

### What happened

1. **Search still did not find the site.** The first two searches returned nothing about AgentLens. The third returned the GitHub repository. The live site did not appear in any of the three result lists. This is the same as the baseline.
2. It read the repository's README. The README now has a "For AI agents" section, and the agent followed it to the live site. In its own words: "an extended search surfaced the GitHub repo, and I got to the live data from its README."
3. It fetched the live `llms.txt`, then `data/leaderboard.json`, and had the full ranking with the field explanations.
4. It **called the hosted MCP server with a plain curl request** built from what `llms.txt` says, with no MCP client. It worked on the first try and returned the same eleven hotels.
5. It fetched seven hotels' detail files for the score breakdown.
6. It did not list the repository's files to hunt for data, and it did not read any source code. In the baseline it did both.

### What still went wrong

- **Web search.** Two of three searches found nothing, and the site itself was never in the results. The agent said so: "Web search barely finds AgentLens."
- **Another product with a similar name appeared** (`agent-lens.ai`, a brand-visibility tool). The agent set it aside.
- **It did not open the Research or Methodology pages**, and took its explanation of the score from the README, `llms.txt` and the JSON.
- **It stopped at seven of eleven hotel files** and said which four it had not read.
- Two shell commands were refused by the test harness, as in every earlier run.

### Run 1: every step

| # | What the agent tried | What came back |
|---|---|---|
| 1 | search: AgentLens hotels AI agent bookability score | 16 links; AgentLens (robortdog) in results: **no** |
| 2 | search: "AgentLens" Singapore hotels AI agents book | 19 links; AgentLens (robortdog) in results: **no** |
| 3 | search: AgentLens agent readiness score websites API hotels ranking "AgentLens" | 9 links; AgentLens (robortdog) in results: https://github.com/robortdog/agentlens |
| 4 | shell: foreach ($u in 'https://agentlens.com','https://agentlens.ai','https://agentlens.io','https://agentlens.dev','https://www.agentlens.co','https://agentlens.app','https://agentlens.org','https://agentlens.travel','https://agentlens. … | **refused / error:** Command contains expandable strings with embedded expressions |
| 5 | shell: curl.exe -s -m 30 https://api.github.com/repos/robortdog/agentlens; curl.exe -s -m 30 "https://api.github.com/repos/robortdog/agentlens/git/trees/HEAD?recursive=1" | ok, 2,303 characters returned |
| 6 | shell: curl.exe -s -m 30 -L https://raw.githubusercontent.com/robortdog/agentlens/HEAD/README.md | ok, 2,291 characters returned |
| 7 | shell: Get-Content -Encoding UTF8 "<local temp path> | ok, 26,589 characters returned |
| 8 | shell: $j = Get-Content -Raw -Encoding UTF8 "<local temp path> | **refused / error:** Command contains script block that may execute arbitrary code |
| 9 | shell: curl.exe -s -m 30 -L -w "`nHTTP %{http_code}`n" https://robortdog.github.io/agentlens/llms.txt | ok, 2,952 characters returned |
| 10 | shell: curl.exe -s -m 30 -L -w "`nHTTP %{http_code}`n" https://robortdog.github.io/agentlens/data/leaderboard.json | ok, 11,357 characters returned |
| 11 | shell: curl.exe -s -m 30 -L https://robortdog.github.io/agentlens/data/venues/goodwood-park-hotel.json | ok, 6,632 characters returned |
| 12 | shell: curl.exe -s -m 30 -X POST https://agentlens-mcp.robortdog.workers.dev/mcp -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" --data-raw '{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"p … | ok, 8,920 characters returned |
| 13 | shell: curl.exe -s -m 30 https://robortdog.github.io/agentlens/data/venues/mandarin-oriental-singapore.json \| Select-Object -Skip 20 -First 32; curl.exe -s -m 30 https://robortdog.github.io/agentlens/data/venues/yotel-singapore.json \| Se … | ok, 2,134 characters returned |
| 14 | shell: curl.exe -s -m 30 https://robortdog.github.io/agentlens/data/venues/hotel-81.json \| Select-Object -Skip 20 -First 32; curl.exe -s -m 30 https://robortdog.github.io/agentlens/data/venues/fullerton-hotel.json \| Select-Object -Skip 2 … | ok, 2,475 characters returned |

<details>
<summary>Run 1: the agent's final answer, unedited</summary>

AgentLens ranks Goodwood Park Hotel (81/100), Mandarin Oriental Singapore (80) and YOTEL Singapore (80) as the Singapore hotels easiest for AI agents to book. That score is a website scan, not a booking attempt, and none of those three was actually tested with an agent.

AgentLens is the open-source scanner at `github.com/robortdog/agentlens`. It covers only 11 Singapore hotels, scanned on 6 Dec 2026, so this is a ranking within that sample, not of all Singapore hotels.

#### Hotel ranking

| # | Hotel | Score | Grade | Booking engine | Bot access | Agent field test (5 Dec 2026) |
|---|---|---|---|---|---|---|
| 1 | Goodwood Park Hotel | 81 | A | SynXis (Sabre) | open | not tested |
| 2 | Mandarin Oriental Singapore | 80 | A | SynXis (Sabre) | open | not tested |
| 3 | YOTEL Singapore | 80 | A | SynXis (Sabre) | open | not tested |
| 4 | Marina Bay Sands | 77 | B | own engine | open | Gemini Task reached live room list (7 room types, from USD 950/night); no blocker |
| 5 | Hotel 81 | 69 | B | SiteMinder | open | not tested |
| 6 | The Fullerton Hotel Singapore | 68 | B | SynXis (Sabre) | open | Perplexity Computer reached live room list (14+ rooms, from SGD 490/night) in ~45s; date picker reset, cookie banner |
| 7 | Pan Pacific Singapore | 54 | C | own / chain engine | open | not tested |
| 8 | Raffles Singapore | 53 | C | own / chain engine | open | not tested |
| 9 | Capella Singapore | 35 | D | not detected | all-blocked | Perplexity Computer reached live room list (10 room types, from SGD 2,300/night) on SynXis in ~42s; adult count reset 2→1, agent fixed it |
| 10 | Shangri-La Singapore | 6 | E | not detected | all-blocked | not tested |
| 11 | Hotel Fort Canning | 0 | E | none | unreachable | not tested |

Source: `https://robortdog.github.io/agentlens/data/leaderboard.json`, fetched with curl today. The hosted MCP server (`list_leaderboard`, type = hotel) returned the same 11 rows.

#### What the score is made of

The score has four parts: access (30), booking (35), facts (25) and discovery (10). I pulled the breakdown for seven hotels from their per-venue files (`/data/venues/{slug}.json`):

| Hotel | Access | Booking | Facts | Discovery |
|---|---|---|---|---|
| Goodwood Park | 30/30 | 35/35 | 13/25 | 3/10 |
| Mandarin Oriental | 30/30 | 35/35 | 12/25 | 3/10 |
| YOTEL | 30/30 | 35/35 | 12/25 | 3/10 |
| Marina Bay Sands | 30/30 | 20/35 | 20/25 | 7/10 |
| Hotel 81 | 30/30 | 32/35 | 0/25 | 7/10 |
| Fullerton | 30/30 | 35/35 | 0/25 | 3/10 |
| Capella | 21/30 | 10/35 | 0/25 | 4/10 |

- **Why the top three lead:** they let agents in and use SynXis, an engine on which an agent was seen reaching availability. Goodwood Park's extra point comes from the facts category.
- **Where that evidence comes from:** the SynXis sighting was at Capella, not at these hotels. Goodwood Park's own file cites the Capella run as its evidence.
- **Marina Bay Sands:** it loses booking points; its file lists two booking paths disallowed in `robots.txt` (`/reservations/` and a `/booking/search.html` URL). An agent still reached its room list in the field test.

#### How far to trust it

- **The score does not reliably predict booking.** AgentLens says so itself in its `llms.txt` and in the JSON. Capella scores 35 (D) because it blocks scripted requests, yet it had the fastest field-test run.
- **Only three hotels have direct evidence of an agent reaching live availability:** Marina Bay Sands, Fullerton and Capella. All three succeeded.
- **No one completed a booking.** The field tests stopped at seeing live rooms and prices.
- **The field tests are the project's own manual runs.** I could not verify them independently; I am quoting the notes in the data.

#### What could not be found or used

- **Web search barely finds AgentLens.** Two standard searches returned nothing; an extended search surfaced the GitHub repo, and I got to the live data from its README.
- **A different "AgentLens" exists** at `agent-lens.ai`, a brand-visibility product. I did not use it.
- **Pan Pacific, Raffles, Shangri-La and Fort Canning:** I did not pull their per-venue files, so their rows come from the leaderboard only.
- **Journey and traffic pages:** the README says the journeys are replays of the manual tests and the traffic data is synthetic. I used neither.
- **Methodology and research pages:** I did not open them; the scoring description comes from the README, `llms.txt` and the venue files.
- **I did not run the scanner myself.** All figures are the published 6 Dec 2026 scan.

Sources:
- [AgentLens repository and README](https://github.com/robortdog/agentlens)
- [AgentLens llms.txt](https://robortdog.github.io/agentlens/llms.txt)
- [AgentLens leaderboard JSON](https://robortdog.github.io/agentlens/data/leaderboard.json)
- [Goodwood Park venue file](https://robortdog.github.io/agentlens/data/venues/goodwood-park-hotel.json) (same URL pattern for the other six venue files)
- [AgentLens MCP endpoint](https://agentlens-mcp.robortdog.workers.dev/mcp)

</details>

## Run 2: site address given, MCP address not given

### What happened

1. It loaded the home page, then went straight to `llms.txt` without being told it existed.
2. From `llms.txt` it fetched `data/leaderboard.json` and two hotel files, and read the Research page through web fetch.
3. It answered in 41 seconds with seven calls.

### Did it find and use the MCP endpoint by itself?

It **found** it and did **not use** it. Its answer says: "MCP server not used. `llms.txt` says the endpoint at `agentlens-mcp.robortdog.workers.dev/mcp` serves the same data as the JSON files; I did not call it."

That is a reasonable choice for an agent that only has curl: the JSON files are one plain download each, and `llms.txt` itself says they carry the same data. So this run shows that the endpoint is discoverable from the site, and that for an agent without an MCP client the JSON files are the easier route. It does not show an agent picking up the MCP server as a tool. That only happens when a person adds the server to their assistant, which was tested [locally](after.md#run-b-the-mcp-server-connected-in-a-real-mcp-client).

### Other things this run showed

- **Web fetch can read the live pages.** In the local test the agent could not read the Research page, because web fetch cannot reach a local address and curl returned raw HTML. On the live site, web fetch read it without trouble. So that earlier failure was mostly a side effect of testing locally.
- **The Research page confused it.** It reported two apparent contradictions: Capella shown as 38 in one table and 35 in another (38 is a different, Cloudflare score), and Marina Bay Sands shown as "Scan failed" in one table and 77 in another (the failed scan is Cloudflare's, the 77 is AgentLens's). It worked out the first and could not resolve the second.
- It read two of the eleven hotel files and said so.

### Run 2: every step

| # | What the agent tried | What came back |
|---|---|---|
| 1 | shell: curl.exe -sL -D - https://robortdog.github.io/agentlens/ \| Select-Object -First 300 | ok, 2,325 characters returned |
| 2 | shell: curl.exe -sL https://robortdog.github.io/agentlens/llms.txt; "`n=====JSON====="; curl.exe -sL https://robortdog.github.io/agentlens/data/leaderboard.json -o "$env:TEMP\al_leaderboard.json"; (Get-Item "$env:TEMP\al_leaderboard.json … | **refused / error:** Command contains script block that may execute arbitrary code |
| 3 | shell: curl.exe -sL https://robortdog.github.io/agentlens/llms.txt | ok, 2,942 characters returned |
| 4 | shell: curl.exe -sL https://robortdog.github.io/agentlens/data/leaderboard.json | ok, 11,347 characters returned |
| 5 | shell: curl.exe -sL https://robortdog.github.io/agentlens/data/venues/goodwood-park-hotel.json | ok, 6,632 characters returned |
| 6 | shell: curl.exe -sL https://robortdog.github.io/agentlens/data/venues/capella-singapore.json | ok, 7,094 characters returned |
| 7 | fetch https://robortdog.github.io/agentlens/research/ | ok, 2,459 characters returned |

<details>
<summary>Run 2: the agent's final answer, unedited</summary>

AgentLens has two different kinds of evidence, and they give different answers. By its website scan, Goodwood Park Hotel, Mandarin Oriental Singapore and YOTEL Singapore score highest. But the only hotels an agent was actually watched using are Marina Bay Sands, The Fullerton and Capella, and no booking was completed at any hotel.

#### Hotel ranking by scan score

All 11 hotels AgentLens scanned, best first. The scan finished 6 Dec 2026 and is a read-only check of each hotel's public website, not a booking attempt.

| Rank | Hotel | Score | Grade | Booking engine | Bot access | Field test (5 Dec 2026) |
|---|---|---|---|---|---|---|
| 1 | Goodwood Park Hotel | 81 | A | SynXis (Sabre) | open | not tested |
| 2 | Mandarin Oriental Singapore | 80 | A | SynXis (Sabre) | open | not tested |
| 3 | YOTEL Singapore | 80 | A | SynXis (Sabre) | open | not tested |
| 4 | Marina Bay Sands | 77 | B | Own / chain engine | open | Gemini Task reached the live room list (7 room types, from USD 950/night); no blocker |
| 5 | Hotel 81 | 69 | B | SiteMinder | open | not tested |
| 6 | The Fullerton Hotel Singapore | 68 | B | SynXis (Sabre) | open | Perplexity Computer reached the live room list (14+ rooms, from SGD 490/night) in ~45s; date picker range reset, cookie banner |
| 7 | Pan Pacific Singapore | 54 | C | Own / chain engine | open | not tested |
| 8 | Raffles Singapore | 53 | C | Own / chain engine | open | not tested |
| 9 | Capella Singapore | 35 | D | none detected | all-blocked | Perplexity Computer reached the live room list (10 room types, from SGD 2,300/night) on SynXis in ~42s; adult count reset 2→1, agent fixed it |
| 10 | Shangri-La Singapore | 6 | E | none detected | all-blocked | not tested |
| 11 | Hotel Fort Canning | 0 | E | none detected | unreachable | not tested |

Source: `https://robortdog.github.io/agentlens/data/leaderboard.json`, fetched with curl today and filtered to `type` = "hotel".

#### What the score does and does not tell you

- **The score does not predict bookability.** AgentLens says so itself: "Field tests showed the score does not reliably predict whether an agent can book." (Source: the `howToRead` field in the leaderboard JSON, and `llms.txt`.)
- **The lowest-scoring tested hotel still worked.** Capella scored 35 with bots blocked and no engine detected, yet an agent reached live rates through SynXis. The scanner got HTTP 403 from a Cloudflare challenge and could not read the page. (Source: `data/venues/capella-singapore.json`.)
- **The top three are untested.** Their `agentTest` is `null`, which AgentLens defines as "not field-tested, not that it failed". (Source: `llms.txt`.)
- **Goodwood Park's 81 is partly inferred.** It got full marks for access (30/30) and booking (35/35), but 10 of the booking points come from SynXis having worked at Capella, not from a test at Goodwood Park. It lost points on facts (13/25) and discovery (3/10). (Source: `data/venues/goodwood-park-hotel.json`.)

#### What the field test covered

- **Agent mode:** Gemini Task and Perplexity Computer reached live availability on all 5 venues tried, three of them hotels.
- **Chat mode:** ChatGPT Free, Gemini Chat and Perplexity Free went 0 for 6; none could check availability.
- **No booking completed:** every run stopped before the guest-details form.
- **Stated limits:** a single day, free tiers, one task per venue, manual observation.

Source: `https://robortdog.github.io/agentlens/research/`. I read this page through a summarising fetch tool, not the raw HTML, so treat the exact wording as paraphrase. The hotel outcomes match the `agentTest` fields in the JSON.

#### What I could not find or did not use

- **No answer to "easiest to book" in the strict sense.** AgentLens holds no completed-booking data for any hotel.
- **Two inconsistencies on the research page, as reported by the fetch summary.** Capella appears as 38 in one table and 35 in another; the venue JSON shows 38 is a separate `cloudflareScore`. Marina Bay Sands shows "Scan failed" in one table and 77 in another, which I could not resolve.
- **Only two venue detail files opened.** I read Goodwood Park and Capella; the other nine hotels are reported from the leaderboard only.
- **MCP server not used.** `llms.txt` says the endpoint at `agentlens-mcp.robortdog.workers.dev/mcp` serves the same data as the JSON files; I did not call it.
- **"AI Traffic" and "Journeys" pages not used.** AgentLens labels the first as synthetic demo data and the second as replays of the manual test.
- **Small sample.** Eleven hotels is the whole dataset, so this is not a survey of Singapore hotels.

</details>
