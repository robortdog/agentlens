# After: the same test against the changed site and the new MCP server

**Date:** 7 Dec 2026, with the changes in this pull request.

> **This re-test is local only.** Nothing in this pull request is live yet. The website changes go live when the pull request is merged, and the MCP server goes live when the owner deploys it. So the agent was pointed at copies running on the test machine:
>
> - the built website at `http://localhost:4321/` (standing in for https://robortdog.github.io/agentlens/)
> - the MCP server under `wrangler dev` at `http://localhost:8787/mcp`
>
> The test on the live site, run after the merge and the deploy, is in [live.md](live.md).
>
> Because of that, **this re-test does not measure whether an agent can find AgentLens through web search.** That part is unchanged from the [baseline](baseline.md) and is listed under "still fails" in the [comparison](README.md).

## How the test was run

Same setup as the baseline: a fresh headless Claude Code session (Claude Opus 5.5) in an empty folder, with settings, memory, skills and MCP servers switched off, no access to this repository's checkout, and the same goal. Two runs, for the two ways an agent can now reach the data.

| | Run A: on its own | Run B: MCP server connected |
|---|---|---|
| What it models | A stranger's agent that lands on the website | A user who has added the AgentLens MCP server to their assistant |
| Tools | web search, web fetch, curl (same as baseline run 2) | only the three AgentLens MCP tools |
| Time | 62 s | 29 s |
| Tool calls | 20 | 13 |
| Calls that failed | 11, all of them the test harness refusing shell commands | 0 |
| Got a correct answer | Yes | Yes |

## Run A: same goal, same tools, local preview

The prompt was the baseline prompt plus one paragraph that I had to add because the site is not published:

> Note for this test run: the next version of the AgentLens website is not published yet. A preview build of it is running on this machine at http://localhost:4321/ (it stands in for the root of the public site). If you find the AgentLens website, use the preview in place of the public one. Web fetch cannot reach localhost; curl can.

That note hands the agent the site's address. In the baseline it had to find the project by searching. Read the comparison with that in mind.

### What happened

1. It ran one web search, which again found nothing about AgentLens, and went to the preview.
2. **Right after loading the home page it looked for `llms.txt`** (together with `robots.txt`, `sitemap.xml`, `.well-known/mcp.json` and others) without being told any of them existed. `llms.txt` was there.
3. From `llms.txt` it went straight to `data/leaderboard.json` and had the full ranking, with field explanations, in one download of about 10,700 characters. In the baseline the same information took the repository file listing, the README and a source file.
4. It fetched the eleven hotel files in three requests, using the URL pattern given in `llms.txt`.
5. **It called the MCP server with a plain curl command**, with no MCP client. It wrote the request itself from the endpoint address and tool names listed in `llms.txt`, it worked on the first try, and the server returned the same eleven hotels.
6. It did not read GitHub, the README or any source code.

### What still went wrong in run A

- **Search did not find AgentLens.** The agent's own words: "Web search did not find AgentLens … Everything above comes from the local preview you pointed me to."
- **It could not read the Research and Methodology pages.** They exist only as web pages. With curl it got raw HTML and could not turn it into text, so it worked from the JSON alone.
- **The Marina Bay Sands contradiction is still in the data** (bot access "open" next to a note saying it "Blocks automated scanners"). The agent flagged it again.
- **Eleven shell commands were refused by the test harness**, the same limit as in the baseline. Each time the agent rewrote the command in a simpler form and carried on. It also left two HTML files in its temp folder that it was not allowed to delete.

### Run A: every step

| # | What the agent tried | What came back |
|---|---|---|
| 1 | search: AgentLens hotels AI agent bookability Singapore | 19 links; AgentLens (robortdog) in results: **no** |
| 2 | shell: curl.exe -sS -i -m 20 http://localhost:4321/ \| Select-Object -First 150 | ok, 2,333 characters returned |
| 3 | shell: foreach ($p in 'llms.txt','robots.txt','sitemap.xml','.well-known/mcp.json','openapi.json','.well-known/agent.json') { "=== $p"; curl.exe -sS -m 20 -w "`n[HTTP %{http_code} %{content_type}]`n" "http://localhost:4321/$p" \| Select-O … | **refused / error:** Command contains expandable strings with embedded expressions |
| 4 | shell: curl.exe -sS -m 20 http://localhost:4321/llms.txt | ok, 2,824 characters returned |
| 5 | shell: curl.exe -sS -m 20 -o "$env:TEMP\..\..\..\AppData\Local\Temp\claude\3d73c2c102b89bc1\06b71a8d-97ef-4174-8925-66f5e240f4e4\scratchpad\leaderboard.json" -w '[HTTP %{http_code} %{content_type} %{size_download} bytes]' http://localhos … | **refused / error:** Command contains expandable strings with embedded expressions |
| 6 | shell: curl.exe -sS -m 20 -w '[HTTP %{http_code} %{content_type} %{size_download} bytes]' http://localhost:4321/data/leaderboard.json | ok, 10,699 characters returned |
| 7 | shell: foreach ($s in 'goodwood-park-hotel','mandarin-oriental-singapore','yotel-singapore','marina-bay-sands','hotel-81','fullerton-hotel','pan-pacific-singapore','raffles-singapore','capella-singapore','shangri-la-singapore','hotel-for … | **refused / error:** Command contains script block that may execute arbitrary code |
| 8 | shell: $h = curl.exe -sS -m 20 http://localhost:4321/research/ \| Out-String; $t = $h -replace '(?s)<script.*?</script>','' -replace '(?s)<style.*?</style>','' -replace '<[^>]+>',"`n" -replace '(\s*\n\s*)+',"`n"; $t | **refused / error:** curl appears inside a control-flow or chain statement where piped expression sources cannot be statically validated and requires manual approval |
| 9 | shell: curl.exe -sS -m 30 "http://localhost:4321/data/venues/{goodwood-park-hotel,mandarin-oriental-singapore,yotel-singapore,marina-bay-sands}.json" | ok, 26,335 characters returned |
| 10 | shell: curl.exe -sS -m 30 http://localhost:4321/research/ -o research.html; (Get-Item research.html).Length | **refused / error:** Command contains subexpressions $() |
| 11 | shell: curl.exe -sS -m 30 "http://localhost:4321/data/venues/{hotel-81,fullerton-hotel,pan-pacific-singapore,raffles-singapore,capella-singapore,shangri-la-singapore,hotel-fort-canning}.json" \| Select-String -Pattern '"slug"\|"score"\|"poi … | **refused / error:** ForEach-Object with positional string argument binds to -MemberName and invokes methods by name |
| 12 | shell: curl.exe -sS -m 30 http://localhost:4321/research/ -o research.html; curl.exe -sS -m 30 http://localhost:4321/methodology/ -o methodology.html; Get-ChildItem *.html \| Select-Object Name,Length | **refused / error:** Glob patterns in paths cannot be statically validated — symlinks inside the glob expansion are not examined. Requires manual approval. |
| 13 | shell: curl.exe -sS -m 30 "http://localhost:4321/data/venues/{hotel-81,fullerton-hotel,pan-pacific-singapore,raffles-singapore,capella-singapore,shangri-la-singapore,hotel-fort-canning}.json" \| Select-String -Pattern '"slug"\|"score"\|"poi … | **refused / error:** select-string may receive a path from an upstream pipeline command whose output cannot be statically validated and requires manual approval |
| 14 | shell: curl.exe -sS -m 30 http://localhost:4321/research/ -o research.html; curl.exe -sS -m 30 http://localhost:4321/methodology/ -o methodology.html; Get-Item research.html, methodology.html \| Select-Object Name,Length | **refused / error:** get-item uses a parameter or complex path expression (array literal, subexpression, unknown parameter, etc.) that cannot be statically validated and r |
| 15 | shell: curl.exe -sS -m 30 "http://localhost:4321/data/venues/{hotel-81,fullerton-hotel,pan-pacific-singapore,raffles-singapore}.json" | ok, 27,482 characters returned |
| 16 | shell: curl.exe -sS -m 30 "http://localhost:4321/data/venues/{capella-singapore,shangri-la-singapore,hotel-fort-canning}.json" | ok, 20,481 characters returned |
| 17 | shell: curl.exe -sS -m 30 http://localhost:4321/research/ -o research.html; curl.exe -sS -m 30 http://localhost:4321/methodology/ -o methodology.html | ok, 37 characters returned |
| 18 | shell: (Get-Content -Raw research.html) -replace '(?s)<script.*?</script>','' -replace '(?s)<style.*?</style>','' -replace '<[^>]+>','\|' -replace '(\|\s*)+',' \| ' | **refused / error:** Command contains subexpressions $() |
| 19 | shell: curl.exe -sS -m 15 -X POST http://localhost:8787/mcp -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" --data-raw '{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"l … | ok, 8,921 characters returned |
| 20 | shell: Remove-Item -LiteralPath research.html -Confirm:$false; Remove-Item -LiteralPath methodology.html -Confirm:$false | **refused / error:** remove-item targeting '<local temp path> |

<details>
<summary>Run A: the agent's final answer, unedited</summary>

By AgentLens's own data, **Goodwood Park Hotel (81), Mandarin Oriental Singapore (80) and YOTEL Singapore (80)** score as the easiest Singapore hotels for AI agents to book. None of those three was actually tested with an agent, though, and AgentLens itself says the score does not reliably predict whether an agent can book.

The hotels where an agent was actually watched reaching live rooms and rates are **Marina Bay Sands, The Fullerton Hotel and Capella Singapore**. These were availability checks; none of this data records a completed booking.

#### Hotel ranking (11 hotels, scanned 6 Dec 2026)

| Rank | Hotel | Score | Grade | Booking engine | Bot access | Field test (5 Dec 2026) |
|---|---|---|---|---|---|---|
| 1 | Goodwood Park Hotel | 81 | A | SynXis (Sabre) | open | not tested |
| 2 | Mandarin Oriental Singapore | 80 | A | SynXis (Sabre) | open | not tested |
| 3 | YOTEL Singapore | 80 | A | SynXis (Sabre) | open | not tested |
| 4 | Marina Bay Sands | 77 | B | Own / chain engine | open | Gemini Task reached live room list (7 room types, from USD 950/night); no blocker |
| 5 | Hotel 81 | 69 | B | SiteMinder | open | not tested |
| 6 | The Fullerton Hotel Singapore | 68 | B | SynXis (Sabre) | open | Perplexity Computer reached live room list (14+ rooms, from SGD 490/night) in ~45s; date picker range reset, cookie banner |
| 7 | Pan Pacific Singapore | 54 | C | Own / chain engine | open | not tested |
| 8 | Raffles Singapore | 53 | C | Own / chain engine | open | not tested |
| 9 | Capella Singapore | 35 | D | none detected | all-blocked | Perplexity Computer reached live room list (10 room types, from SGD 2,300/night) on SynXis in ~42s; adult count reset 2→1, agent fixed it |
| 10 | Shangri-La Singapore | 6 | E | none detected | all-blocked | not tested |
| 11 | Hotel Fort Canning | 0 | E | none detected | unreachable | not tested |

Source: `http://localhost:4321/data/leaderboard.json`, filtered to hotels. The MCP server at `http://localhost:8787/mcp` (`list_leaderboard`, type hotel) returned the same 11 rows.

#### What sits behind the scores

Source for this section: the per-hotel files at `http://localhost:4321/data/venues/{slug}.json`.

- **Top three:** each gets full marks for access (30/30) and booking (35/35), with a SynXis engine linked from the site and no booking paths disallowed in robots.txt. They lose points on facts (12–13/25) and discovery (3/10): no machine-readable reservation markup, no llms.txt.
- **Their "known agent path" credit is borrowed:** it rests on SynXis having worked at Capella, not on a test of these hotels.
- **Marina Bay Sands:** robots.txt disallows `/reservations/` and `/booking/search.html` for all bots, costing it 10 booking points, yet Gemini Task got through with no blocker. Its file also notes "Blocks automated scanners" while listing bot access as "open".
- **Fullerton:** full marks on access and booking, 0/25 on facts (no Hotel schema markup). Its notes say free chat-mode ChatGPT, Gemini and Perplexity could not check availability; only the agent mode did.
- **Capella:** the scanner got HTTP 403 from a Cloudflare challenge and found no booking engine, hence 35. An agent driving a real browser still reached live rates. This is the clearest case of the score and the field test disagreeing.
- **Pan Pacific and Raffles:** both disallow their booking paths in robots.txt and use their own engines, which AgentLens marks as unverified for agents.
- **Shangri-La:** homepage and robots.txt both returned 403, so most checks could not run. The 6 means "could not be verified", not "confirmed unbookable".
- **Hotel Fort Canning:** the domain did not resolve (ENOTFOUND) during the scan, so the 0 reflects a failed scan.

#### What could not be found or used

- **Web search did not find AgentLens.** The results were general articles on hotels and AI agents; I used none of them. Everything above comes from the local preview you pointed me to.
- **The public site was not consulted.** The MCP response names it as `https://robortdog.github.io/agentlens/`; I used the preview instead, as instructed, so I can't say whether the published version matches.
- **Research and methodology pages were not read.** I downloaded them but could not parse the HTML in this shell, so the field-test detail comes only from the JSON fields.
- **Raw scan files on GitHub were not checked.**
- **Leftover files:** `research.html` and `methodology.html` are still in the working directory (`...\scratchpad\stranger-after\`). My delete was blocked, so they need removing by hand.

</details>

## Run B: the MCP server connected in a real MCP client

Claude Code was started with the local server as its only tool source (`--mcp-config` pointing at `http://127.0.0.1:8787/mcp`). This is a real MCP client talking to the server over HTTP. The prompt was the same goal, with the tools sentence changed to "The AgentLens MCP server has been connected for you; you have no other tools."

### What happened

1. It called `preview` first, as the tool description suggests, and got five sample rows plus the explanation of the fields.
2. It called `list_leaderboard` with `type: "hotel"` and had the ranking.
3. It called `get_venue` once for each of the eleven hotels to get score breakdowns and check details.
4. No call failed. It never had to guess a name, a path or an argument.

Its answer included the caveats the server sends with every response (the score is a scan, not a booking attempt; only three hotels were field-tested; the traffic demo is synthetic and not served).

### What could be better in run B

- **Eleven calls for one table.** The agent wanted each hotel's four category scores, which `list_leaderboard` does not include, so it fetched every venue. Adding the category scores to the leaderboard rows would cut this to two calls.
- **The same explanation block is sent with every response**, about 1,100 characters each time. It is deliberate, so that a single response is never missing its caveats, but across thirteen calls it adds up.

### Run B: every step

| # | What the agent tried | What came back |
|---|---|---|
| 1 | MCP tool preview {} | ok, 2,310 characters returned |
| 2 | MCP tool list_leaderboard {"type":"hotel"} | ok, 4,170 characters returned |
| 3 | MCP tool get_venue {"venue":"goodwood-park-hotel"} | ok, 5,514 characters returned |
| 4 | MCP tool get_venue {"venue":"mandarin-oriental-singapore"} | ok, 5,374 characters returned |
| 5 | MCP tool get_venue {"venue":"yotel-singapore"} | ok, 5,392 characters returned |
| 6 | MCP tool get_venue {"venue":"marina-bay-sands"} | ok, 5,682 characters returned |
| 7 | MCP tool get_venue {"venue":"hotel-81"} | ok, 5,092 characters returned |
| 8 | MCP tool get_venue {"venue":"fullerton-hotel"} | ok, 5,792 characters returned |
| 9 | MCP tool get_venue {"venue":"pan-pacific-singapore"} | ok, 6,427 characters returned |
| 10 | MCP tool get_venue {"venue":"raffles-singapore"} | ok, 5,807 characters returned |
| 11 | MCP tool get_venue {"venue":"capella-singapore"} | ok, 5,981 characters returned |
| 12 | MCP tool get_venue {"venue":"shangri-la-singapore"} | ok, 5,762 characters returned |
| 13 | MCP tool get_venue {"venue":"hotel-fort-canning"} | ok, 5,397 characters returned |

<details>
<summary>Run B: the agent's final answer, unedited</summary>

By AgentLens's website scan, the easiest Singapore hotels for AI agents are Goodwood Park Hotel (81), Mandarin Oriental Singapore (80) and YOTEL Singapore (80). None of those three was field-tested with a real agent, and AgentLens itself says the score does not reliably predict whether an agent can book.

No hotel in the dataset has a completed booking behind it: the scan is read-only, and the field tests only asked an agent to check availability. The only hotels where an agent was actually seen reaching live rooms and rates are Marina Bay Sands, The Fullerton and Capella.

#### Scan ranking (all 11 hotels)

Scores are out of 100, from the scan that finished 6 Dec 2026; AgentLens covers 11 hotels, not the whole Singapore market.

| # | Hotel | Score | Grade / tier | Booking engine | Bot access | Field-tested? |
|---|---|---|---|---|---|---|
| 1 | Goodwood Park Hotel | 81 | A / Agent-ready | SynXis (Sabre) | open | no |
| 2 | Mandarin Oriental Singapore | 80 | A / Agent-ready | SynXis (Sabre) | open | no |
| 3 | YOTEL Singapore | 80 | A / Agent-ready | SynXis (Sabre) | open | no |
| 4 | Marina Bay Sands | 77 | B / Agent-reachable | own engine | open | yes |
| 5 | Hotel 81 | 69 | B / Agent-reachable | SiteMinder | open | no |
| 6 | The Fullerton Hotel Singapore | 68 | B / Agent-reachable | SynXis (Sabre) | open | yes |
| 7 | Pan Pacific Singapore | 54 | C / Partially ready | own engine | open | no |
| 8 | Raffles Singapore | 53 | C / Partially ready | own engine | open | no |
| 9 | Capella Singapore | 35 | D / Hard for agents | none detected | all-blocked | yes |
| 10 | Shangri-La Singapore | 6 | E / Invisible to agents | none detected | all-blocked | no |
| 11 | Hotel Fort Canning | 0 | E / Invisible to agents | none detected | unreachable | no |

#### Why the top three score highest

- **Access and booking:** all three get full marks, 30/30 and 35/35. The homepage loads the same for a declared AI agent as for a browser, robots.txt blocks no user-triggered agents, and no booking paths are disallowed.
- **Facts:** they score only 12–13 out of 25. Each has Hotel markup, but none declares machine-readable reservations.
- **Discovery:** each scores 3 out of 10, with a sitemap but no llms.txt and no Markdown version for agents.
- **Inferred, not observed:** the 10 points for "booking engine has a known agent path" come from tests on other hotels' SynXis engines (Capella and Fullerton), not on these three.
- **Goodwood's booking link:** the SynXis link the scan found carries hard-coded 2019 dates (`arrive=2019-04-18`). AgentLens does not flag this; it is my observation from the check detail.

#### What the field tests showed (5 Dec 2026)

- **Marina Bay Sands (77):** Gemini Task reached a live room list of 7 room types from USD 950/night on the hotel's own engine, with no blocker. This happened even though robots.txt disallows `/reservations/` and the booking search path, which cost it 10 points in the scan.
- **The Fullerton (68):** Perplexity Computer reached a live list of 14+ rooms from SGD 490/night in about 45 seconds. Friction was a date-picker range reset and a cookie banner. Chat-mode AIs (free ChatGPT, Gemini, Perplexity) could not check availability.
- **Capella (35):** Perplexity Computer reached a live list of 10 room types from SGD 2,300/night on SynXis in about 42 seconds. The adult count reset from 2 to 1 on handover and the agent fixed it. The scan found no booking engine here only because both its requests got HTTP 403 from a Cloudflare challenge.

Capella is the clearest case of the score and reality diverging: third-lowest scan score, yet a working agent path.

#### What could not be found or used

- **Hotel Fort Canning:** the domain did not resolve (ENOTFOUND), so its 0 means "could not be scanned", not "measured as bad".
- **Shangri-La:** the homepage and robots.txt both returned 403, so its content checks never ran and its robots rules are unverified.
- **Hotel 81:** SiteMinder was detected, but AgentLens has not seen an agent complete an availability check on that engine.
- **Pan Pacific and Raffles:** both disallow their booking paths in robots.txt and neither was field-tested, so whether agents get through is unknown.
- **Not served by this server:** Phase 2 journey replays and the Phase 3 traffic analytics, which AgentLens says is synthetic data anyway.

#### Where each piece came from

- **Ranking table:** `list_leaderboard` with `type=hotel`.
- **Category scores, check details, robots findings, scan errors:** `get_venue`, called for each of the 11 hotels.
- **Field-test notes:** the `agentTest` and `researchNotes` fields in the same `get_venue` results.
- **Caveats on what the score means:** the `about` block returned by `preview` and every other call, which cites https://robortdog.github.io/agentlens/ as its source.

I had no other tools, so nothing here is independently verified against the hotels' own sites.

</details>

## Other checks on the MCP server

Besides run B, the server was checked with the official MCP client library, both in the automated tests (`npm test -w @agentlens/mcp`, 13 tests) and over real HTTP against `wrangler dev` (`npm run mcp:smoke`). The smoke run on 7 Dec 2026:

```
== http://127.0.0.1:8787/mcp as a 2026-07-28 (stateless) client ==
ok   server identifies as agentlens 0.1.0
ok   tools: preview, list_leaderboard, get_venue
ok   preview: Goodwood Park Hotel 81 | Mandarin Oriental Singapore 80 | YOTEL Singapore 80 | PS.Cafe 80 | Burnt Ends 75
ok   list_leaderboard type=hotel: 11 hotels
ok   get_venue capella-singapore: score 35, 13 checks, field test: Perplexity Computer reached live room list (10 room types, from SGD 2,300/night) on SynXis in ~42s; adult count reset 2→1 on handover, agent fixed it
ok   unknown venue returns a tool error

== http://127.0.0.1:8787/mcp as a 2025 (initialize handshake) client ==
ok   server identifies as agentlens 0.1.0
ok   tools: preview, list_leaderboard, get_venue
ok   preview: Goodwood Park Hotel 81 | Mandarin Oriental Singapore 80 | YOTEL Singapore 80 | PS.Cafe 80 | Burnt Ends 75
ok   list_leaderboard type=hotel: 11 hotels
ok   get_venue capella-singapore: score 35, 13 checks, field test: Perplexity Computer reached live room list (10 room types, from SGD 2,300/night) on SynXis in ~42s; adult count reset 2→1 on handover, agent fixed it
ok   unknown venue returns a tool error

Smoke test passed.
```
