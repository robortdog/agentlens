# Baseline: can a stranger's AI agent find and use AgentLens?

**Date:** 7 Dec 2026, before any change in this pull request.
**Tested against:** the live public web (the GitHub repository and https://robortdog.github.io/agentlens/ as they were that day).

## How the test was run

A fresh AI agent was started with no knowledge of this project: a new headless Claude Code session (`claude -p`, model Claude Opus 5.5) in an empty temporary folder, with project settings, memory, skills and MCP servers all switched off. It could not see this repository's checkout. It was given one instruction, the kind a real user might type:

> Find out which Singapore hotels are easiest for AI agents to book, using AgentLens.
>
> You have web search, web fetch, and curl. Nothing else is set up for you. Give me the answer with the actual data behind it and say where each piece came from. If something could not be found or used, say so plainly rather than guessing.

Every step below is taken from the session's machine-written transcript, not from the agent's own account. Local temp-folder paths are replaced with `<local temp path>`; nothing else is edited.

The test was run twice, because the first run had a setup mistake on my side.

| | Run 1 | Run 2 |
|---|---|---|
| Tools the agent really had | web search, web fetch | web search, web fetch, curl |
| Why | My test script asked for a shell tool that does not exist on this Windows machine, so curl was missing although the prompt promised it | Script fixed |
| Time | 86 s | 125 s |
| Tool calls | 12 | 34 |
| Calls that failed | 0 | 7 |
| Web searches before AgentLens appeared | 3 | 3 |
| Got a correct answer | Yes | Yes |

## Result in one paragraph

Both runs got to a correct answer, so AgentLens was not invisible. But neither run got it from the product. The agent found the **GitHub repository** on its third search, never found the live site through search, and then worked like a developer: it listed the repository's files, guessed which ones held data, and read raw files and source code. The live dashboard was opened once in run 1 and only pinged in run 2. The agent also looked for an MCP server or API and found none.

## Where it got stuck or had to guess

1. **The first two searches found nothing about AgentLens.** Natural queries ("AgentLens hotels AI agent bookability score Singapore") returned general articles about hotels and AI. AgentLens only appeared once the agent put the name in quotes and added "API" or "booking". In both runs the hit was the GitHub repository. The live site, https://robortdog.github.io/agentlens/, did not appear in any of the eight result lists.
2. **A different project with the same name turned up.** One search returned `agentkitai.github.io/agentlens`, an unrelated tool. The agent ignored it, but a less careful one could have followed it.
3. **No machine-readable way in.** The site had no `llms.txt`, no published JSON and no API. The agent searched specifically for "AgentLens MCP server" and "MCP API docs" and got unrelated travel servers.
4. **It had to guess where the data was.** In run 2 it downloaded the full file listing of the repository (about 80,000 characters) and the whole README (about 37,000) to work out that `data/results/index.json` was the leaderboard and that each venue had its own file. In run 1 it opened the `data/results` folder page for the same reason.
5. **It read source code to understand the score.** Run 2 fetched `packages/scanner/src/score.ts` (17,000 characters of TypeScript) to learn what the four score categories were and how many points each carried.
6. **Eleven separate downloads for one table.** To show the score breakdown per hotel, run 2 fetched every hotel's raw scan file, around 15,000 characters each. Run 1 gave up after two of the eleven and said so.
7. **Run 1 never saw raw data.** With only web fetch, every page came back as a summary written by another model. The agent pointed this out itself: "web fetch … summarises pages rather than returning them verbatim".
8. **The data confused it in places.** Both runs noticed that the dashboard shows "agents reached availability" for the top three hotels although no agent was ever run against them (the credit comes from the booking engine having worked at another hotel). Both flagged that Marina Bay Sands is recorded as open to bots while a note in the same file says "Blocks automated scanners". Run 2 found two different durations for the same journey.

Six of the seven failed calls in run 2 were the test harness refusing shell commands the agent wrote (for example piping curl into a filter). They are a limit of my test setup, not of AgentLens, and they cost the agent time. The seventh was a hotel's own website failing to resolve.

## Run 1: every step (web search and web fetch only)

| # | What the agent tried | What came back |
|---|---|---|
| 1 | search: AgentLens hotels AI agent bookability score Singapore | 16 links; AgentLens (robortdog) in results: **no** |
| 2 | search: "AgentLens" hotel agent readiness ranking API | 20 links; AgentLens (robortdog) in results: **no** |
| 3 | search: "AgentLens" hotels "agent" booking score Singapore hotel ranking | 9 links; AgentLens (robortdog) in results: https://github.com/robortdog/agentlens |
| 4 | search: AgentLens travel hospitality "agentlens" MCP API docs | 9 links; AgentLens (robortdog) in results: https://github.com/robortdog/agentlens |
| 5 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/README.md | ok, 3,524 characters returned |
| 6 | fetch https://github.com/robortdog/agentlens | ok, 1,638 characters returned |
| 7 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/research/2026-12-sg-hotel-fnb.md | ok, 2,812 characters returned |
| 8 | fetch https://github.com/robortdog/agentlens/tree/HEAD/data/results | ok, 721 characters returned |
| 9 | fetch https://robortdog.github.io/agentlens/ | ok, 2,544 characters returned |
| 10 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/index.json | ok, 2,872 characters returned |
| 11 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/goodwood-park-hotel.json | ok, 3,837 characters returned |
| 12 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/marina-bay-sands.json | ok, 2,610 characters returned |

<details>
<summary>Run 1: the agent's final answer, unedited</summary>

I've finished pulling the AgentLens data (the leaderboard, the raw scan files and the field-test write-up); here is what it shows.

#### Answer

By AgentLens's scan of 6 Dec 2026, the easiest Singapore hotels for AI agents to book are **Goodwood Park Hotel (81, A)**, **Mandarin Oriental Singapore (80, A)** and **YOTEL Singapore (80, A)**. These are the only three in its top "Agent-ready" tier, and all three use the SynXis (Sabre) booking engine.

No agent was actually run against any of those three. The only hotels where an agent was observed reaching live rooms and prices are Marina Bay Sands, The Fullerton and Capella, and Capella scores 35 (D) on the scan.

#### Scan leaderboard (11 hotels, score out of 100)

| # | Hotel | Score | Grade | Tier | Booking engine | Bot access | Agent actually tested? |
|---|---|---|---|---|---|---|---|
| 1 | Goodwood Park Hotel | 81 | A | Agent-ready | SynXis (Sabre) | open | No |
| 2 | Mandarin Oriental Singapore | 80 | A | Agent-ready | SynXis (Sabre) | open | No |
| 3 | YOTEL Singapore | 80 | A | Agent-ready | SynXis (Sabre) | open | No |
| 4 | Marina Bay Sands | 77 | B | Agent-reachable | Own engine | open | Yes, reached rooms |
| 5 | Hotel 81 | 69 | B | Agent-reachable | SiteMinder | open | No |
| 6 | The Fullerton Hotel Singapore | 68 | B | Agent-reachable | SynXis (white-label) | open | Yes, reached rooms |
| 7 | Pan Pacific Singapore | 54 | C | Partially ready | Own / chain | open | No |
| 8 | Raffles Singapore | 53 | C | Partially ready | Own / chain (Accor) | open | No |
| 9 | Capella Singapore | 35 | D | Hard for agents | Not visible to scanner | all blocked | Yes, reached rooms |
| 10 | Shangri-La Singapore | 6 | E | Invisible to agents | Not visible to scanner | all blocked | No |
| 11 | Hotel Fort Canning | 0 | E | Invisible to agents | none | unreachable (DNS failure) | No |

Scores, grades, tiers, engines and bot access come from `data/results/index.json` in the repo (scan timestamp 2026-12-06T02:24:51Z). They match the README and the live dashboard.

#### What the score measures

The score is a read-only check of each hotel's website, not a booking attempt. It has four parts: Access (30), Booking (35), Facts (25) and Discovery (10). I opened two of the per-hotel scan files to see the breakdown:

| Hotel | Access | Booking | Facts | Discovery | Main points lost |
|---|---|---|---|---|---|
| Goodwood Park | 30/30 | 35/35 | 13/25 | 3/10 | No reservation markup, no llms.txt |
| Marina Bay Sands | 30/30 | 20/35 | 20/25 | 7/10 | robots.txt disallows its booking paths |

Goodwood Park's full booking marks include 10 points for a "known agent path" on SynXis. That check rests on AgentLens's own December tests on that engine at other hotels, not on a test of Goodwood Park. The dashboard shows "✓ Agents reached availability" for the top three for the same reason, while their agent-journey field in `index.json` is null.

I did not open the other nine per-hotel files, so I have no breakdown for them.

#### What agents actually did (field tests, 5 Dec 2026)

From `research/2026-12-sg-hotel-fnb.md`:

| Agent | Hotel | Result | Price shown | Friction |
|---|---|---|---|---|
| Perplexity Computer | Capella | 10 room types in about 42 s | from SGD 2,300/night | Adult count reset from 2 to 1; agent fixed it |
| Perplexity Computer | The Fullerton | 14+ rooms in about 45 s | from SGD 490/night | Date picker reset; cookie banner |
| Gemini Task | Marina Bay Sands | 7 room types | from USD 950/night | None reported |

- **Chat mode failed everywhere:** ChatGPT, Gemini and Perplexity in chat mode all failed to check availability at The Fullerton (0 of 3).
- **No booking was completed:** every agent was told to stop before the guest-details step, so no test reached a payment page.
- **The score did not predict success:** the write-up itself says the low-scoring and scanner-blocking sites "worked as well as" the high-scoring one.

#### Limits

- **Small sample:** the write-up describes the tests as "Single day, free tiers, one task per venue in round 2, manual observation." ChatGPT's agent mode and paid tiers were not tested.
- **Scanner blind spot:** it reads static HTML only, so booking engines loaded by JavaScript can be missed. Capella is an example: the scan saw no engine, but the agent booked through SynXis.
- **Inconsistent data on Marina Bay Sands:** its scan file records the site as open with normal responses, while the same file's research note says it "blocks automated scanners" and the Cloudflare scan failed.
- **Not independently verified:** I did not re-run the scanner or test any hotel site myself, and I had no shell or curl in this session. Everything above is AgentLens's published data, read through web fetch, which summarises pages rather than returning them verbatim.
- **Coverage:** this is 11 hotels chosen by the project, not all Singapore hotels.

Sources:
- [robortdog/agentlens repo and README](https://github.com/robortdog/agentlens)
- [Live dashboard](https://robortdog.github.io/agentlens/)
- [data/results/index.json](https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/index.json)
- [goodwood-park-hotel.json](https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/goodwood-park-hotel.json)
- [marina-bay-sands.json](https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/marina-bay-sands.json)
- [Field-test write-up](https://raw.githubusercontent.com/robortdog/agentlens/HEAD/research/2026-12-sg-hotel-fnb.md)

</details>

## Run 2: every step (web search, web fetch and curl)

"Characters returned" is what the agent received. Where a download was too large the harness saved it to a temp file and returned a short stub, which is why the README shows as about 2,000 characters; the agent then read the saved file in later steps.

| # | What the agent tried | What came back |
|---|---|---|
| 1 | search: AgentLens hotels AI agent bookability score Singapore | 16 links; AgentLens (robortdog) in results: **no** |
| 2 | search: "AgentLens" hotel "agent readiness" OR "agent-ready" OR "bookable by AI agents" ranking | 14 links; AgentLens (robortdog) in results: **no** |
| 3 | search: "AgentLens" hotels API agents booking | 9 links; AgentLens (robortdog) in results: https://github.com/robortdog/agentlens |
| 4 | search: AgentLens MCP server hotel search "agentlens" | 9 links; AgentLens (robortdog) in results: https://github.com/robortdog/agentlens |
| 5 | shell: curl.exe -sL https://raw.githubusercontent.com/robortdog/agentlens/HEAD/README.md; "`n=====TREE====="; curl.exe -sL "https://api.github.com/repos/robortdog/agentlens/git/trees/HEAD?recursive=1" \| ConvertFrom-Json \| ForEach-Object … | **refused / error:** Command contains script block that may execute arbitrary code |
| 6 | shell: curl.exe -sL https://raw.githubusercontent.com/robortdog/agentlens/HEAD/README.md | ok, 2,267 characters returned |
| 7 | shell: curl.exe -sL "https://api.github.com/repos/robortdog/agentlens/git/trees/HEAD?recursive=1" | ok, 2,322 characters returned |
| 8 | shell: curl.exe -sL https://api.github.com/repos/robortdog/agentlens \| Select-String -Pattern '"(full_name\|description\|homepage\|default_branch\|pushed_at\|updated_at\|stargazers_count\|spdx_id)"' | **refused / error:** select-string may receive a path from an upstream pipeline command whose output cannot be statically validated and requires manual approval |
| 9 | shell: Get-Content -Encoding UTF8 "<local temp path> | ok, 2,295 characters returned |
| 10 | shell: Select-String -Path "<local temp path> | ok, 13,899 characters returned |
| 11 | shell: $d="<local temp path>"; New-Item -ItemType Directory -Force $d \| Out-Null; $b="https://raw.githubusercontent.com/robortdog/agentlens/HEAD … | **refused / error:** Command contains expandable strings with embedded expressions |
| 12 | shell: New-Item -ItemType Directory -Force '<local temp path>' \| Out-Null; Set-Location '<local temp path> … | **refused / error:** Compound command changes working directory (Set-Location/Push-Location/Pop-Location/New-PSDrive) — relative paths cannot be validated against the orig |
| 13 | shell: New-Item -ItemType Directory -Force '<local temp path>' \| Out-Null; curl.exe -sL 'https://raw.githubusercontent.com/robortdog/agentlens/H … | **refused / error:** This PowerShell command contains multiple operations. The following part requires approval: New-Item -ItemType Directory -Force '<local temp path> |
| 14 | shell: Get-Content -Encoding UTF8 '<local temp path> | ok, 12,162 characters returned |
| 15 | shell: curl.exe -sL 'https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/index.json' | ok, 8,227 characters returned |
| 16 | shell: curl.exe -sL 'https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/journeys/index.json' | ok, 2,472 characters returned |
| 17 | shell: curl.exe -sL 'https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/sg-venues.csv' | ok, 2,971 characters returned |
| 18 | shell: curl.exe -sL 'https://raw.githubusercontent.com/robortdog/agentlens/HEAD/packages/scanner/src/score.ts' | ok, 17,268 characters returned |
| 19 | shell: curl.exe -sL 'https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/goodwood-park-hotel.json' | ok, 15,726 characters returned |
| 20 | shell: curl.exe -sL 'https://raw.githubusercontent.com/robortdog/agentlens/HEAD/research/2026-12-sg-hotel-fnb.md' | ok, 7,008 characters returned |
| 21 | shell: curl.exe -sL 'https://api.github.com/repos/robortdog/agentlens/commits?per_page=5' | ok, 24,022 characters returned |
| 22 | shell: (curl.exe -sL 'https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/mandarin-oriental-singapore.json' \| ConvertFrom-Json).score \| Select-Object total,grade,byCategory,checks \| ConvertTo-Json -Depth 4 -Compress | **refused / error:** Command contains subexpressions $() |
| 23 | shell: curl.exe -sL -o NUL -w '%{http_code} %{url_effective}' 'https://robortdog.github.io/agentlens/' | ok, 42 characters returned |
| 24 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/mandarin-oriental-singapore.json | ok, 2,310 characters returned |
| 25 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/yotel-singapore.json | ok, 2,236 characters returned |
| 26 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/marina-bay-sands.json | ok, 2,584 characters returned |
| 27 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/hotel-81.json | ok, 1,874 characters returned |
| 28 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/fullerton-hotel.json | ok, 2,733 characters returned |
| 29 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/pan-pacific-singapore.json | ok, 2,590 characters returned |
| 30 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/raffles-singapore.json | ok, 2,235 characters returned |
| 31 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/capella-singapore.json | ok, 2,135 characters returned |
| 32 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/shangri-la-singapore.json | ok, 2,117 characters returned |
| 33 | fetch https://raw.githubusercontent.com/robortdog/agentlens/HEAD/data/results/hotel-fort-canning.json | ok, 1,878 characters returned |
| 34 | shell: curl.exe -sL -o NUL -m 20 -w '%{http_code} %{url_effective} err=%{errormsg}' 'https://www.hotelfortcanning.com/' | **refused / error:** Exit code 6 000 https://www.hotelfortcanning.com/ err=Could not resolve host: www.hotelfortcanning.com |

<details>
<summary>Run 2: the agent's final answer, unedited</summary>

**Goodwood Park Hotel (81), Mandarin Oriental Singapore (80) and YOTEL Singapore (80) are the easiest Singapore hotels for AI agents to book, by AgentLens's scan score.** No agent was actually run against those three. The hotels where an agent was watched reaching live room rates are Marina Bay Sands, The Fullerton and Capella.

AgentLens is an open-source scanner at [github.com/robortdog/agentlens](https://github.com/robortdog/agentlens) with a [live dashboard](https://robortdog.github.io/agentlens/). I did not run it myself; everything below is its published data from a batch scan on 6 Dec 2026 covering 11 hotels.

#### Hotel leaderboard

Scores are out of 100, split into access (30), booking (35), facts (25) and discovery (10).

| # | Hotel | Score | Grade | Access | Booking | Facts | Discovery | Booking engine found |
|---|---|---|---|---|---|---|---|---|
| 1 | Goodwood Park Hotel | 81 | A | 30 | 35 | 13 | 3 | SynXis (Sabre) |
| 2 | Mandarin Oriental Singapore | 80 | A | 30 | 35 | 12 | 3 | SynXis (Sabre) |
| 3 | YOTEL Singapore | 80 | A | 30 | 35 | 12 | 3 | SynXis (Sabre) |
| 4 | Marina Bay Sands | 77 | B | 30 | 20 | 20 | 7 | Own engine |
| 5 | Hotel 81 | 69 | B | 30 | 32 | 0 | 7 | SiteMinder |
| 6 | The Fullerton Hotel Singapore | 68 | B | 30 | 35 | 0 | 3 | SynXis (on `secure.fullertonhotels.com`) |
| 7 | Pan Pacific Singapore | 54 | C | 30 | 20 | 0 | 4 | Own / chain engine |
| 8 | Raffles Singapore | 53 | C | 30 | 20 | 0 | 3 | Own / chain engine |
| 9 | Capella Singapore | 35 | D | 21 | 10 | 0 | 4 | None visible (HTTP 403 to scripts) |
| 10 | Shangri-La Singapore | 6 | E | 6 | 0 | 0 | 0 | None visible (HTTP 403 to scripts) |
| 11 | Hotel Fort Canning | 0 | E | 0 | 0 | 0 | 0 | Not scanned (DNS failure) |

- **Top three:** all load normally for a declared AI agent, link to SynXis, and have no robots.txt rules against booking paths. Goodwood's extra point comes from having a price range in its hotel markup.
- **Marina Bay Sands, Pan Pacific, Raffles:** each loses 10 booking points because robots.txt disallows the booking URL, and 5 more for using an own engine.
- **Hotel 81 and Fullerton:** full or near-full booking marks, but no hotel schema markup on the homepage, so 0 for facts.
- **Capella and Shangri-La:** a Cloudflare challenge returned 403 to both the browser-style and agent-style requests, so the scanner could not see a booking engine.

#### What was actually tested with an agent

Only three hotels had a real agent attempt, in manual tests on 5 Dec 2026 for 2 adults, 20–22 Dec. All three reached live availability and stopped before guest details.

| Hotel | Agent | Result | Friction | Time | Scan score |
|---|---|---|---|---|---|
| Capella Singapore | Perplexity Computer | 10 room types, from SGD 2,300/night (SynXis) | Adult count reset 2 → 1 on handover; agent fixed it | ~42 s | 35 |
| The Fullerton | Perplexity Computer | 14+ room types, from SGD 490/night | Cookie banner; date-picker range reset | ~45 s | 68 |
| Marina Bay Sands | Gemini Task | 7 room types, from USD 950/night (own engine) | None | Not recorded | 77 |

By this evidence Marina Bay Sands was the smoothest observed run, and Capella worked despite its low scan score.

#### Limits of the data

- **The score is not a booking test.** AgentLens's own README says the scan did not predict agent success, and that only a journey shows whether an agent can book.
- **The top three are inferred.** Their "known agent path" points come from SynXis working at Capella, not from a test on their own sites.
- **Journeys on the dashboard are replays.** The README says no live batch was run (no API key was available); the five journeys are the manual runs rebuilt as simulations, with wireframe screenshots.
- **Hotel Fort Canning's 0 is a non-result.** The scanner got a DNS failure; `www.hotelfortcanning.com` still did not resolve when I tried it today.
- **Durations disagree for Marina Bay Sands.** The README and write-up say "not recorded", while `data/journeys/index.json` lists 29.6 s, which I take to be the replay's runtime.
- **Small sample.** Eleven hotels, one scan on one day, one agent task per tested hotel, free tiers only.
- **No outside corroboration.** Web search found no independent coverage of AgentLens; the repo and its dashboard are the only sources.

#### Where each piece came from

All paths are in the `robortdog/agentlens` repo, read from its default branch.

- **Scores, grades, engines, access verdicts:** `data/results/index.json` (generated 2026-12-06T02:24:51Z).
- **Category breakdowns and check details:** the per-hotel files in `data/results/`. I read Goodwood Park's directly; the other nine were extracted by a summarising fetch tool, and each one's category points sum to its index total.
- **Scoring weights and grade bands:** `packages/scanner/src/score.ts`.
- **Agent test results:** `research/2026-12-sg-hotel-fnb.md`, repeated in `data/sg-venues.csv` and `data/journeys/index.json`.
- **Replay caveat and "scan does not predict" statement:** `README.md`.
- **Dashboard:** `https://robortdog.github.io/agentlens/` returned HTTP 200; I did not read its rendered pages.

Sources:
- [robortdog/agentlens on GitHub](https://github.com/robortdog/agentlens)
- [AgentLens live dashboard](https://robortdog.github.io/agentlens/)
- [AgentLens field-test write-up](https://github.com/robortdog/agentlens/blob/HEAD/research/2026-12-sg-hotel-fnb.md)

</details>
