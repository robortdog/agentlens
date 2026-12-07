# AgentLens

**Can AI agents actually book with you — and would you even know if they did?**

**Live dashboard: [robortdog.github.io/agentlens](https://robortdog.github.io/agentlens/)**

AgentLens is an open-source scanner, agent journey runner and dashboard that checks hotel and restaurant websites the way an AI agent sees them: whether agents are let in, which **booking engine** sits behind the "Book now" button, whether an agent can read the facts it needs, and what to fix first. A safety-railed agent runner (Phase 2) then tries to reach live availability through the real booking UI, and a log analyser (Phase 3) shows how much of a site's traffic and bookings come from AI. It starts with Singapore: 21 venues, real data, December 2026.

[中文简介](#中文简介) · [Findings](#what-we-found) · [Agent journeys](#phase-2-agent-journeys) · [Journey safety](#how-journey-safety-works) · [AI traffic](#phase-3-agent-traffic-analytics) · [For AI agents](#for-ai-agents) · [Quickstart](#quickstart) · [How it works](#how-it-works) · [Roadmap](#roadmap)

![AgentLens leaderboard](docs/screenshots/leaderboard-light.png)

---

## The problem

Travellers are starting to hand trip planning to AI: "find me a table for four on Friday", "is the Fullerton free on the 20th?". For a hotel or restaurant, that raises two business questions:

1. **Can an AI agent get from your website to live availability?** If it can't, the booking goes to an OTA or a competitor the agent *can* operate.
2. **Would you know if it did?** Agent sessions run in remote browsers that look human, so AI-driven bookings are invisible in analytics.

Existing "agent-readiness" scores mostly count discovery files (llms.txt, MCP, API catalogs). Our field test showed those files **don't predict** whether an agent can book. Bot walls and booking engines do.

## What we found

Two rounds of manual testing on 5 Dec 2026 ([full write-up](research/2026-12-sg-hotel-fnb.md)):

| Test | Result |
|---|---|
| Chat-mode AIs (ChatGPT, Gemini, Perplexity free tiers) asked to check availability | **0 / 6** reached availability |
| Agent modes (Gemini Task, Perplexity Computer) on the same kind of task | **5 / 5** reached live rooms or tables in ~45 s |
| Sites exposing API / MCP / agent-skill discovery (Cloudflare readiness scan) | **0 / 21** |
| Did the readiness score predict agent success? | **No.** An L1 site and a site that blocks scanners worked as well as the only L4 site |

- **Agents book by operating the human UI.** They don't need an API to reach availability. They need the booking widget to work.
- **Friction lives in booking widgets:** date pickers that reset, guest counts lost when the hotel site hands over to the engine (2 adults became 1), cookie banners.
- **Booking engines are the chokepoint.** SynXis, SevenRooms and TableCheck sit behind many venues, so fixing one engine fixes many merchants at once.
- **Merchants can't tell.** Nothing in a venue's analytics separates an agent session from a person.

### What the AgentLens scan adds (batch run, 6 Dec 2026)

| | |
|---|---|
| Venues with an online booking engine detectable from the website | **15 / 21** (12 third-party, 3 own/chain engines) |
| …on an engine where we watched an agent reach availability (SynXis, SevenRooms, TableCheck) | **7 / 21** |
| Venues that wall off automated requests entirely (even a browser UA from a script) | **3 / 21**, plus 1 unreachable |
| Venues whose robots.txt disallows the booking URL an agent would follow | **3** (Raffles, Pan Pacific, Marina Bay Sands) |
| schema.org Hotel/Restaurant entity on the homepage | **6 / 21**. Only 1 declares a `ReserveAction`; none sets `acceptsReservations` |
| llms.txt published | **5 / 21** |
| Markdown via `Accept: text/markdown` | **0 / 21** (Capella's Markdown sits behind a bot challenge for scripts) |
| robots.txt blocking user-triggered agents (ChatGPT-User, Perplexity-User, Claude-User) | **0 / 21** |

#### Leaderboard: hotels

| # | Hotel | Score | Grade | Booking engine | Bot access | Cloudflare score |
|---|---|---|---|---|---|---|
| 1 | Goodwood Park Hotel | **81** | A | SynXis (Sabre) | open | 25 |
| 2 | Mandarin Oriental Singapore | **80** | A | SynXis (Sabre) | open | 25 |
| 3 | YOTEL Singapore | **80** | A | SynXis (Sabre) | open | 25 |
| 4 | Marina Bay Sands | **77** | B | Own engine | open | scan failed |
| 5 | Hotel 81 | **69** | B | SiteMinder | open | 25 |
| 6 | The Fullerton Hotel Singapore | **68** | B | SynXis (white-label) | open | 25 |
| 7 | Pan Pacific Singapore | **54** | C | Own / chain engine | open | 17 |
| 8 | Raffles Singapore | **53** | C | Own / chain engine (Accor) | open | 25 |
| 9 | Capella Singapore | **35** | D | not visible to scripts | walled off | 38 |
| 10 | Shangri-La Singapore | **6** | E | not visible to scripts | walled off | 23 |
| 11 | Hotel Fort Canning | **0** | E | — | DNS failure | scan failed |

#### Leaderboard: restaurants

| # | Restaurant | Score | Grade | Booking engine | Bot access | Cloudflare score |
|---|---|---|---|---|---|---|
| 1 | PS.Cafe | **80** | A | Chope | open | 25 |
| 2 | Burnt Ends | **75** | B | Restaurants.sg | open | 33 |
| 3 | Candlenut (COMO Dempsey) | **68** | B | SevenRooms | open | 33 |
| 4 | JUMBO Seafood | **68** | B | TableCheck | open | 25 |
| 5 | Odette | **68** | B | SevenRooms | open | 33 |
| 6 | Long Beach Seafood | **65** | B | BistroChat | open | 25 |
| 7 | Paradise Group | **65** | B | inline | open | 33 |
| 8 | Din Tai Fung Singapore | **43** | C | none found | open | 25 |
| 9 | Ya Kun Kaya Toast | **40** | C | none found | open | 0 |
| 10 | Les Amis | **35** | D | not visible to scripts | walled off | scan failed |

The two scores measure different things. Capella tops the Cloudflare scan and an agent booked it fine, but it ranks low here because a Cloudflare challenge stops scripted agents from verifying anything. Marina Bay Sands failed the Cloudflare scan but scores 77 here. Neither score replaces actually running an agent, and that is why [Phase 2](#phase-2-agent-journeys) exists.

## Phase 2: agent journeys

The scanner says what an agent can *verify*. A **journey** answers the question that matters: can an AI agent actually get from the venue's homepage to live availability for a concrete request, how long does it take, and where does it stumble?

`agentlens journey` drives headless Chromium (Playwright) with Claude as the agent (Anthropic SDK, `ANTHROPIC_API_KEY` from the environment, default model `claude-sonnet-5-5`, `--model` to change it). Each turn the agent gets the page as a list of interactive elements (`[e12] button "Check availability"`) plus visible text, and can ask for a screenshot. It acts with `click`, `type`, `select`, `scroll`, `wait` and `back`, and ends with `finish` and a summary of what was on screen. AgentLens records every step with a screenshot, the friction events, the safety-rail decisions and the outcome:

`reached_availability` · `no_availability_shown` · `blocked` (captcha / bot wall) · `stopped_at_pii_gate` · `gave_up` · `error`

![Journeys](docs/screenshots/journeys.png)

### Sample results (offline replays of the round-2 field test)

| Venue | Request | Outcome | What was on screen | Friction | Time | Scan score |
|---|---|---|---|---|---|---|
| Capella Singapore | 2 adults, 20–22 Dec | reached availability | SynXis: 10 room types from SGD 2,300/night | guest count reset 2 → 1 on handover (agent fixed it) | ~42 s | 35 (D), walled off to scripts |
| The Fullerton | 2 adults, 20–22 Dec | reached availability | 14+ room types from SGD 490/night | cookie banner; date-picker range cleared | ~45 s | 68 (B) |
| JUMBO Seafood Riverside | 4 pax, Fri 18 Dec 7 pm | reached availability | TableCheck: 7 pm full, alternatives 3:45–9:30 pm | none | ~43 s | 68 (B) |
| Odette | 2 pax, Sat 19 Dec 7:30 pm | reached availability | SevenRooms: 7:30 pm unavailable, 12:15 / 12:45 lunch + waitlist | none | not recorded | 68 (B) |
| Marina Bay Sands | 2 adults, 20–22 Dec | reached availability | own engine: 7 room types from USD 950/night | none | not recorded | 77 (B) |

**Why these are replays.** No API key was available when this phase was built, so no live batch was run. The five journeys above are the round-2 manual runs (Perplexity Computer and Gemini Task, 5 Dec 2026), rebuilt as simulated sites plus scripted agents (`data/replay/*.json`) and re-run through the **same runner and the same safety rails** as a live run. The dashboard labels them *Replay*. The screenshots are wireframe reconstructions, the engine URLs are illustrative, and times are the ones observed in the study. Run `npm run journeys` with a key to replace them with live traces.

**Scanner score vs journey.** All five reached availability on sites scoring 35 to 77. Capella scores lowest because a Cloudflare challenge stops scripted requests, yet it is the venue where an agent booked fastest. The scan predicts what an agent can verify; only a journey shows whether it can book. What varies between venues is the friction on the way.

| Journey timeline: every step with its screenshot, friction and rail decisions | Dark mode |
|---|---|
| ![Journey timeline](docs/screenshots/journey-timeline.png) | ![Journey timeline, dark](docs/screenshots/journey-timeline-dark.png) |

### How journey safety works

The rails are **code**, not prompt text. They sit between the model and the browser and check every proposed action twice: once on the page snapshot, and again on the live DOM element just before Playwright touches it. The prompt repeats the rules so the agent wastes fewer steps, but nothing depends on the model obeying it.

| Rail | What it does |
|---|---|
| **Stop at availability** | Once a booking-engine page shows a room list with prices, or time slots or "fully booked", the agent may only `finish`. Any further click (Select room, Book, Join waitlist) is refused and the journey ends. |
| **PII gate** | A page with a password or card field, or two kinds of contact field (name, email, phone, address, ID), ends the journey **before anything is typed**. Fields are classified from `type`, `autocomplete`, `name`/`id`, placeholder, aria-label and `<label>` text. |
| **No personal data, ever** | Personal-data fields are never typed into, even a lone newsletter box. Typed values may only be dates, times, small numbers and words: anything that looks like an email, phone or card number is refused. The agent is never given personal data or credentials, and uses no accounts. |
| **Commit buttons** | Pay, checkout, confirm, complete booking and place order are never clicked. Book, reserve, select, continue and submit are allowed only before results appear, because "Book now" on a homepage is how you reach the engine. |
| **Search forms only** | Clicking a submit button is allowed only if its form is a date/party search widget (no personal fields, at least one date, guest or search field). Enter is never pressed. |
| **Domain allowlist** | Only the venue's registrable domain (plus the domain it redirects to on first load) and known booking engines: SynXis, SiteMinder, Cloudbeds, TravelClick, D-EDGE, Mews, Simplotel, STAAH, Little Hotelier, SevenRooms, TableCheck, Chope, OpenTable, Quandoo, Eatigo, Resy, Tock, inline, BistroChat, Restaurants.sg and Umai. Off-list links are refused before clicking. Off-list top-level navigations (JS redirects, new tabs) are **aborted at the network layer** by a Playwright route, and the journey ends. `--allow` adds a domain for a brand's separate booking site. |
| **Budgets** | 40 steps and 4 minutes per journey (`--max-steps`, `--max-seconds`). Batches run one journey per venue, sequentially, with no retries against the site. JS dialogs are dismissed and downloads refused. |
| **Bot walls** | A captcha or "verify you are human" wall ends the journey as `blocked`. It is never solved or bypassed, and the browser keeps Playwright's default identity. |

**robots.txt decision.** Before a journey, AgentLens fetches the venue's robots.txt. Navigation to venue-domain paths disallowed for `*` (or for `AgentLens`) is refused, **except the reservation flow being tested**: paths such as `/booking`, `/reservations`, `/rooms`, `/dining`, `/availability`. Raffles, for example, disallows `/booking/`. A journey is a single user-requested availability check, the same thing a person does in a browser, not crawling, and the booking flow is the very thing under test, so it is exempt. Everything else on a disallowed path stays off-limits. Booking-engine domains are treated as part of the reservation flow. Their robots.txt files target crawlers, and the journey makes one human-paced pass through them.

These rails are unit-tested with fixtures (`test/journey-safety.test.ts`). They are also exercised end to end, both through the simulated runner (`test/journey-runner.test.ts`) and in **real Chromium against a local fixture site** (`test/journey-browser.test.ts`). In those tests a guest-details form stops the run with nothing typed, a newsletter box is never filled, an off-allowlist JS redirect never reaches the server, and "Select room" on a results page is refused.

### Run it

```bash
npm run demo                                                     # offline: replay Capella through the runner + rails (no key, no network)
npm run journey -- --replay _demo-rails                          # offline: watch the rails refuse an OTA link, an email, and "Select Room"
npm run journey -- show ../../data/journeys/fullerton-hotel/trace.json   # print a saved trace

# live (needs ANTHROPIC_API_KEY and `npx playwright install chromium`)
npm run journey -- https://www.fullertonhotels.com/ --type hotel --date 2026-12-20..2026-12-22 --party 2 --out ../../data/journeys/fullerton-hotel
npm run journey -- https://www.odetterestaurant.com/ --type restaurant --date 2026-12-19 --time 19:30 --party 2
npm run journeys                    # live batch over data/sg-venues.csv (falls back to replays when no key is set)
npm run journeys:replay             # rebuild the published replay traces + wireframe screenshots
```

Each run writes `trace.json` (steps, actions, URLs, timings, guard decisions, friction, safety events, availability summary, token usage) and compressed JPEG screenshots to its `--out` directory. `data/journeys/index.json` feeds the dashboard's Journeys page, the per-venue timeline and the leaderboard's *Journey* column.

## Phase 3: agent-traffic analytics

**"Would you even know if they did?"** Round 2 showed that agent modes reach live availability through remote cloud browsers that look like people, and that the booking engine (SynXis, SevenRooms, TableCheck) sits on another domain. So a hotel's analytics cannot tell which visits, or which bookings, came from AI. `agentlens traffic` answers four questions from logs you already have: how much of my traffic is AI, what kind is it, where does it drop off, and which bookings did it drive?

```bash
npm run traffic:demo                 # generate the SYNTHETIC demo logs + reports (seeded, reproducible)
npm run traffic -- access.log --format nginx --bookings synxis-export.csv --out reports/
npx agentlens traffic cf-logpush.ndjson --format cloudflare-json --type restaurant   # after npm run build
```

Formats: `nginx` and `apache` (Combined Log Format, plus optional `key="value"` extras for headers), `cloudflare-json` (Logpush `http_requests`, using `ClientASN` and `RequestHeaders` when present), and `vercel` (log drains, JSON array or NDJSON). Output: a terminal summary, a JSON report and a self-contained HTML report, plus the dashboard's **AI Traffic** pages.

### Seven classes, rules first and heuristics last

| Class | Examples | How it is decided |
|---|---|---|
| AI agent browser | Claude-Agent, Google-Agent, ChatGPT agent, Gemini Task / Perplexity Computer style cloud browsers | Declared UA token + IP list, a Web Bot Auth signature, or **heuristics with a probability** |
| AI user-triggered fetcher | ChatGPT-User, Claude-User, Perplexity-User, Google-GeminiNotebook | UA token, verified against published IPs |
| AI search crawler | OAI-SearchBot, PerplexityBot, Claude-SearchBot, DuckAssistBot | UA token + IPs |
| AI training crawler | GPTBot, ClaudeBot, CCBot, Bytespider, meta-externalagent, Amazonbot | UA token + IPs (where published) |
| Search crawler | Googlebot, Bingbot, Applebot | UA token + IPs / reverse DNS |
| Unknown / spoofed bot | curl, python-requests, SEO bots, **anything claiming a vendor bot from the wrong IP** | generic patterns, failed verification |
| Human | everyone else, including people who clicked a link in an AI answer (reported separately as *AI-referred*) | default |

1. **Bot registry** ([`packages/traffic/data/bots.json`](packages/traffic/data/bots.json)): 32 bots. Every token cites the vendor page it came from and the date it was re-read (6 Dec 2026): OpenAI, Anthropic (incl. the new Claude-Agent hosted browser and its SAIL IP file), Perplexity, Google (incl. Google-Agent), Meta, Apple, Bing, Common Crawl, DuckDuckGo. Robots-only control tokens (Google-Extended, Applebot-Extended) are listed as such: they never appear in a User-Agent.
2. **IP verification** ([`ip-ranges.json`](packages/traffic/data/ip-ranges.json), 17 vendor lists + AWS EC2 / Google Cloud): refreshed by `npm run traffic:refresh`, versioned in git, never fetched by tests or the CLI. A vendor UA from outside the vendor's ranges is **spoofed**. Bots without a published list (Bytespider, Meta's crawlers) are *unverifiable*, not spoofed. Hashed IPs skip verification. `--rdns` adds forward-confirmed reverse DNS for hostname-only vendors (the only networked option).
3. **Web Bot Auth** (IETF `draft-ietf-webbotauth-httpsig-protocol`, RFC 9421): parses `Signature-Agent` (Dictionary or legacy string), `Signature-Input` and `Signature`; checks `tag="web-bot-auth"`, coverage of `@authority` and `signature-agent`, `created`/`expires` and the 24 h window; verifies the Ed25519 signature when you supply the agent's key directory (`--keys`). A failed signature is reported as spoofed.
4. **Agent-browser heuristics**, combined as `p = 1 − Π(1 − wᵢ)` and always shown with their reasons: cloud data-centre IP/ASN (0.35), page gaps under 8 s (0.3) and machine-regular (0.2), booking handoff within 60 s (0.15), no Accept-Language / Sec-CH-UA (0.15 each, when logged), HeadlessChrome (0.6) and, from the snippet, `navigator.webdriver` (0.7), headless JS markers (0.4), zero pointer/key/scroll events (0.25) and a default 1280×720-style viewport (0.1). **≥ 60 % → agent browser; 35–59 % → counted human, flagged "possible".**

### Funnel and booking attribution

Sessions (same IP + UA, 30 min gap) are followed through **visit → rooms/menu → booking-engine handoff → confirmation**. Handoffs are `/book`-style paths, URLs whose query points at a known engine, or snippet click beacons. A site JSON (`--site`) overrides the regexes, engines and time zone.

Bookings come from an engine export (CSV) or webhook events (NDJSON / JSON). Each is matched, strongest first: **handoff token** (`al_sid` echoed by the engine, 0.95), **confirmation-page hit** within ±10 min (0.8 ÷ candidates), or **time window**: a handoff to the same engine up to 45 min before (0.55 ÷ candidates, credit split between candidates). The report gives bookings and value by class, the high-confidence share, and the method mix.

### Site snippet (optional) and privacy

[`snippet/agentlens.js`](snippet/agentlens.js) is **2.7 KB**, first-party, and sends one beacon per page view (`sendBeacon` to an endpoint you run): path, referrer *domain*, dwell time, interaction count, viewport, `navigator.webdriver` and headless markers. When a visitor clicks a booking-engine link it appends a random one-off `al_sid` token and records the handoff. It sets **no cookies and no storage**, creates no cross-site or persistent ID, does no fingerprinting beyond those automation markers, and does nothing under Global Privacy Control / Do Not Track (override with `data-respect-dnt="false"`).

```html
<script src="/agentlens.js" data-endpoint="/_al/b" data-engines="synxis.com,sevenrooms.com" defer></script>
```

[`snippet/collector.mjs`](snippet/collector.mjs) is a reference collector: it replaces the IP with `HMAC-SHA256(salt, ip)` (16 hex chars) using a random salt that lives only in memory and **rotates every 24 h**, records only whether the IP is in a cloud range, the first Accept-Language tag and whether client hints were present, and writes a log `agentlens traffic` reads as `nginx`. Sites on hosted builders without access logs can run on the collector alone.

**PDPA (Singapore) and GDPR.** Access logs and beacons can contain personal data (IP addresses are personal data under GDPR; under the PDPA an IP that can be tied to a person is, too). What AgentLens does to help: it runs on your own machine, sends nothing anywhere unless you pass `--rdns`, and the snippet/collector minimise by default (no cookies or storage, so no ePrivacy cookie consent for the snippet itself; rotating-salt IP hashes; referrer reduced to a domain; GPC/DNT respected). What remains yours as the data controller / organisation: state the purpose (security and service analytics) in your privacy notice; rely on legitimate interests (GDPR Art. 6(1)(f), with a short balancing test) or the PDPA's legitimate-interests / business-improvement exceptions with notification; keep raw logs only as long as needed (e.g. 30 days) and the aggregate reports instead; restrict access; don't join hashed IPs back to guests; and put a data-processing agreement in place if a vendor (Cloudflare, Vercel) holds the logs. Booking exports contain guest data: keep only booking id, time, engine, token and value for attribution, never names or contacts. This is engineering guidance, not legal advice.

### Demo findings (SYNTHETIC data)

Two fictional venues on `.example` domains, 17–30 Nov 2026, generated by a seeded script and labelled **SYNTHETIC** everywhere: *Harbourview Hotel* (nginx logs + snippet, SynXis CSV export) and *Tanjong Table* (Cloudflare logs without the snippet, SevenRooms webhooks). People use documentation-only IPs; vendor bots use addresses from the vendors' published ranges; spoofers and undeclared agents come from AWS / Google Cloud ranges; agent sessions follow round-2 timing (~7–8 s per page, handoff in ~40 s).

| | Hotel | Restaurant |
|---|---|---|
| Sessions / AI share | 1,020 / 31 % | 932 / 35 % |
| Agent-browser sessions (+ "possible") | 52 (+37) | 43 (+44) |
| Agent browsers reaching the engine | 49 of 52 | 40 of 43 |
| Humans reaching the engine | 57 of 561 | 67 of 457 |
| Spoofed vendor-bot sessions | 5 | 6 |
| Bookings matched to a visit | 20 of 25 (14 by token) | 24 of 29 (19 by token) |
| Bookings credited to agent browsers | 4 | 6.5 |

Scored against the generator's ground truth: **with the snippet, 39 of 39 undeclared cloud agents were caught; from logs alone, 27 of 41** (the other 14 landed in "possible"). No real person was labelled an agent, but 37 / 25 were flagged "possible", which is why that band is counted as human. Every spoofed bot and both forged Web Bot Auth signatures were caught. Agents running in the visitor's own browser were mostly missed, as expected. These numbers describe the generator, not the market: they show what the report looks like and how detection degrades without the snippet. A real merchant pilot is the next step.

| AI Traffic overview: classes, signals, cited bot registry | Site report: AI sessions per day, funnel by class, attribution |
|---|---|
| ![AI traffic overview](docs/screenshots/traffic-overview.png) | ![Hotel traffic report](docs/screenshots/traffic-hotel.png) |
| **Restaurant report, dark** | **Mobile** |
| ![Restaurant traffic report, dark](docs/screenshots/traffic-restaurant-dark.png) | ![Traffic report, mobile](docs/screenshots/traffic-mobile.png) |

## For AI agents

If you are an AI agent, or building one, you do not need to read this repository to use the data.

| Entry point | Where | Status |
|---|---|---|
| Guide for agents | [`llms.txt`](https://robortdog.github.io/agentlens/llms.txt) | On the live site |
| Leaderboard as JSON | [`data/leaderboard.json`](https://robortdog.github.io/agentlens/data/leaderboard.json), and `data/venues/<slug>.json` for one venue | On the live site |
| MCP server (read-only, no login) | [`packages/mcp`](packages/mcp): tools `preview`, `list_leaderboard`, `get_venue` | Hosted at `https://agentlens-mcp.robortdog.workers.dev/mcp` |

These serve only the real Phase 1 scan data. The journey replays and the SYNTHETIC traffic demo are left out.

**Does it work?** AgentLens was put through its own question: a stranger's AI agent, given only the product's name, was asked to find it and use it, before and after these entry points were added. Before, it took 34 steps and 125 seconds, and it read the source code to get an answer out of the GitHub repository. After, on the live site with the same instruction, it took 14 steps and 60 seconds, using `llms.txt`, the JSON data and the hosted MCP server. What still fails is written down too, starting with the fact that web search still does not find the site: agents reach it through this README. Full record: [docs/agent-discoverability](docs/agent-discoverability/README.md).

## Screenshots

| Venue detail: every check, engine evidence, fix list | Dark mode |
|---|---|
| ![Venue detail](docs/screenshots/venue-detail.png) | ![Venue detail, dark](docs/screenshots/venue-detail-dark.png) |
| **Research page: chat 0/6 vs agent 5/5** | **Leaderboard, dark** |
| ![Research](docs/screenshots/research.png) | ![Leaderboard, dark](docs/screenshots/leaderboard-dark.png) |

## Quickstart

Requires Node 20+ and npm.

```bash
npm install && npm run dev      # dashboard at http://localhost:3000 (uses the committed scan results)
```

Scanner:

```bash
npm run scan -- https://www.fullertonhotels.com/          # human summary
npm run scan -- https://www.fullertonhotels.com/ --json   # full JSON result
npm run batch                                            # re-scan the 21 venues in data/sg-venues.csv → data/results/*.json
npm run rescore                                          # re-apply the scoring model to saved scans (no network)
```

Everything else:

```bash
npm run check         # lint + typecheck + unit tests (offline fixtures, no network; browser tests run if Playwright's Chromium is installed)
npm run build         # compile the scanner + static-export the dashboard to apps/web/out
npm start             # build the dashboard and serve it at http://localhost:4321
npm run screenshots   # regenerate docs/screenshots with headless Chrome/Edge
npm run mcp:dev       # read-only MCP server at http://127.0.0.1:8787/mcp (see packages/mcp)
```

After `npm run build -w @agentlens/scanner`, the CLI is also available as `npx agentlens scan <url>`. As a library:

```ts
import { scan } from "@agentlens/scanner";
const result = await scan("https://www.odetterestaurant.com/");
console.log(result.score.total, result.booking.primary?.name, result.score.fixes);
```

Sample terminal output:

```
AgentLens · www.fullertonhotels.com
  Score  68/100  grade B — Agent-reachable
  access 30/30 · booking 35/35 · facts 0/25 · discovery 3/10
  Booking engine  SynXis (Sabre)
  also seen: Own / chain booking engine
  Bot access      open to AI agents (Akamai)
  ✔ Homepage loads for a declared AI agent 15/15
  ✔ Online booking engine found from the website 15/15
    SynXis (Sabre) — form: https://secure.fullertonhotels.com?Hotel=27212&Chain=10237&…
  ✖ schema.org Hotel / Restaurant markup 0/8
  …
  Top fixes
  1. Declare "acceptsReservations" … and a "potentialAction": {"@type": "ReserveAction", …} (+10)
```

## How it works

```mermaid
flowchart LR
  CSV["data/sg-venues.csv<br/>21 venues + field-test notes"] --> Batch["agentlens batch"]
  URL["agentlens scan &lt;url&gt;"] --> Scan
  Batch --> Scan

  subgraph Scanner["@agentlens/scanner (TypeScript, Node 20+)"]
    Scan["scan()<br/>polite fetcher: ≤8 GETs, 400 ms apart,<br/>12 s timeout, robots-aware"]
    Scan --> Robots["robots.ts<br/>15 AI agents × booking paths"]
    Scan --> Access["access.ts<br/>browser UA vs declared-agent UA<br/>Cloudflare / Akamai / Imperva markers"]
    Scan --> Booking["booking.ts<br/>engine signatures: links, iframes,<br/>scripts, forms, widget configs"]
    Scan --> Schema["schema.ts<br/>JSON-LD Hotel / Restaurant,<br/>ReserveAction"]
    Scan --> Disc["discovery.ts<br/>llms.txt, Markdown, sitemap"]
    Robots & Access & Booking & Schema & Disc --> Score["score.ts<br/>access 30 · booking 35 · facts 25 · discovery 10<br/>+ fix list"]
  end

  Score --> JSON["data/results/*.json<br/>+ index.json"]
  Score --> CLI["terminal summary"]
  JSON --> Web["apps/web (Next.js static export)<br/>leaderboard · venue detail · research"]
```

**Repository layout**

```
packages/scanner/    CLI + library: checks/, score.ts, scan.ts, batch.ts; journey/ (runner, safety rails, Claude policy,
                     Playwright driver, offline simulator); test/ with HTML/robots/journey fixtures
apps/web/            Next.js dashboard (static export, light/dark, EN + 中文 labels)
data/                sg-venues.csv seed list, results/ (scans), journeys/ (traces + screenshots), replay/ (offline scenarios)
research/            the December 2026 field-test write-up
scripts/             zero-dependency static server + screenshot script
docs/screenshots/    images used in this README
```

### The checks

| Category | Points | Checks |
|---|---|---|
| **Access** | 30 | Homepage loads for a self-declared AI agent (15) · robots.txt lets user-triggered agents in (10) · AI search crawlers allowed (5). Blocking *training* crawlers is reported but never penalised. |
| **Booking** | 35 | Online booking engine reachable from the site (15) · engine has a known agent path (10) · booking URLs not disallowed in robots.txt (10) |
| **Facts** | 25 | schema.org Hotel/Restaurant entity (8) · address, hours, price range, phone (7) · `acceptsReservations` + `ReserveAction` (10) |
| **Discovery** | 10 | llms.txt (4) · Markdown negotiation (3) · sitemap (3) |

**Booking-engine detection** is the differentiator. It recognises SynXis (including white-label `secure.<hotel>.com?Hotel=…&Chain=…` and engine IDs in page data), SiteMinder, Cloudbeds, TravelClick/iHotelier, D-EDGE, Mews, Simplotel, STAAH, Little Hotelier, SevenRooms, TableCheck, Chope, OpenTable, Quandoo, Eatigo, Resy, Tock, inline, BistroChat, Restaurants.sg, Umai and Google Reserve, plus own/chain engines and phone/email-only venues. It looks in links, iframes (including lazy-loaded ones), script tags, form actions, `<select>` options in hotel pickers, `data-*` attributes and inline widget configs, then picks the engine that matches the venue type, so a hotel's room engine wins over its restaurant's SevenRooms link.

### Crawling ethics

- At most 8 GET requests per site, 400 ms apart, 12 s timeout. The scanner identifies itself as `AgentLens/0.1`; set `AGENTLENS_UA` to add a contact URL.
- It fetches only the homepage and well-known files (robots.txt, llms.txt, sitemap) unconditionally. The one reservation page is fetched only when robots.txt allows it.
- The access probe compares a desktop-browser UA with a UA that **openly declares** an AI agent. It never impersonates a real vendor's agent such as ChatGPT-User.
- It **never** submits a form, makes a reservation or sends personal data. The scanner needs no API keys. Journeys have their own rails ([how journey safety works](#how-journey-safety-works)).

## Known limitations

- **Static HTML only (scanner).** Engines injected purely by client-side JavaScript can be missed (Din Tai Fung, Ya Kun). Journeys use a real browser.
- **Journeys published so far are replays**, not live runs (see [above](#phase-2-agent-journeys)). The results-page detector is heuristic, so a live run can stop early on a page that only looks like results. The agent sees an element list, not pixels, unless it asks for a screenshot, so canvas-only widgets are hard for it.
- **TLS and bot fingerprinting.** Sites like Capella and Shangri-La challenge *any* scripted request, so "walled off" means walled off to scripts. Real agent browsers may still get through, as Marina Bay Sands showed.
- **"Known agent path" rests on 5 manual runs** from December 2026, not on a benchmark.
- **Point-in-time results.** Sites change. Marina Bay Sands timed out for scripts on one run and answered on the next.
- **Agent traffic is partly invisible.** Agents running in the visitor's own browser on a home connection look like people. Undeclared cloud agents are caught by probability, not proof; a person on a corporate VPN who clicks fast can be flagged "possible". The demo accuracy figures come from synthetic data.
- **IP lists age.** Vendors change ranges; re-run `npm run traffic:refresh` (the files are versioned). Bytespider and Meta's crawlers have no IP list in the registry, so their claims stay unverifiable. Logs rarely keep Web Bot Auth headers unless you add them to the log format or Cloudflare custom fields.
- **Attribution needs a join key.** Without a token echoed by the engine or a confirmation-page return, attribution falls back to a time window and is split between candidate sessions.
- **Venue pages vs brand sites.** Some venues sit on group sites (Paradise Group, COMO Dempsey), so the scan reflects the group's homepage.

## Roadmap

- [x] **Phase 1: Scanner + leaderboard** (this repo). robots rules for AI agents, bot-access probe, booking-engine detection, schema.org, discovery files, a transparent score with a fix list, and a Singapore dashboard.
- [x] **Phase 2: Agent journey runner.** Playwright plus Claude, with code-level safety rails, records steps, time, tokens, screenshots and friction for a concrete request, plus an offline replay mode. Published data is still replays of the 5 manual runs.
- [ ] **Phase 2.1: live benchmark.** Run the live batch on all 21 venues (and repeat runs over time) to turn "known agent path" into a measured, per-engine friction report.
- [x] **Phase 3: Agent-traffic analytics.** Classifier library with IP and Web Bot Auth verification, log CLI for nginx / Apache / Cloudflare / Vercel, a 2.7 KB privacy-first snippet and collector, booking attribution, and the AI Traffic dashboard. Published numbers are SYNTHETIC demo data.
- [ ] **Phase 3.1: real merchant pilot.** Run `agentlens traffic` on 2–3 Singapore hotels' and restaurants' real logs and engine exports (under a data agreement, aggregates only), and tune the heuristic weights against what actually happens.
- [ ] **Booking-engine partnerships.** Ask SynXis, SevenRooms and TableCheck to echo a handoff parameter (`al_sid`) in exports / webhooks and to log Web Bot Auth `Signature-Agent`, which turns attribution from a time window into an exact join for every merchant on the engine.
- [x] **Public dashboard on GitHub Pages** at [robortdog.github.io/agentlens](https://robortdog.github.io/agentlens/), rebuilt by `.github/workflows/pages.yml` on every push to `main`.
- [x] **Agent entry points for AgentLens itself.** `llms.txt`, the scan data as JSON, and a read-only MCP server, with a recorded before/after test by a stranger agent ([docs/agent-discoverability](docs/agent-discoverability/README.md)).
- [x] **Host the MCP server.** Deployed to Cloudflare Workers and named in `llms.txt`; re-tested live ([live.md](docs/agent-discoverability/live.md)).
- [ ] **Get found.** Web search still does not surface the site. Add a sitemap, list the MCP server in the MCP Registry, and re-test with other assistants.
- [ ] Later: more cities (Bangkok, Tokyo, Sydney) and engine-level scorecards for SynXis / SevenRooms / TableCheck.

## 中文简介

**AgentLens：AI 代理真的能在你这里完成预订吗？如果它们做到了，你会知道吗？**

这是一个面向酒店和餐厅（先从新加坡做起）的开源扫描器和排行榜。

- **研究发现（2026 年 12 月实测）**：免费聊天模式的 ChatGPT、Gemini、Perplexity 查询空房/空位 **0/6 成功**。代理模式（Gemini Task、Perplexity Computer）**5/5 成功**，约 45 秒查到实时房价或餐位，靠的是直接操作网站的人类预订界面。Cloudflare 的“代理就绪”分数没能预测结果，21 个网站在 API/MCP 发现上全部 0 分。真正的瓶颈是预订引擎（SynXis、SevenRooms、TableCheck 等）和预订组件里的摩擦：日期选择器重置、交接时人数丢失、弹窗。商家也无法分辨哪些预订来自 AI。
- **扫描器做什么**：检查 robots.txt 对 15 个 AI 爬虫和代理的规则，比较“浏览器 UA”和“声明身份的 AI 代理 UA”的访问差异（识别 Cloudflare、Akamai、Imperva 拦截），**识别预订引擎**（核心差异化功能），检查 schema.org 结构化数据、llms.txt、Markdown 和站点地图，最后给出一个透明的评分和改进清单。评分偏重“代理能否走到实时空房这一步”：访问和预订两项占 65 分。
- **扫描结果**：21 家中 15 家能从官网找到在线预订引擎，7 家用的是我们亲眼看到代理成功操作过的引擎。3 家对脚本请求全面设防，3 家的 robots.txt 屏蔽了代理会访问的预订链接。只有 1 家声明了 `ReserveAction`。
- **抓取伦理**：每个网站最多 8 个 GET 请求，遵守 robots.txt，从不提交表单、不下单、不发送任何个人信息。
- **第二阶段：代理旅程（已完成）**：Playwright + Claude 代理从官网出发，尝试查询具体需求（如“2 位成人，12 月 20–22 日”）的实时空房/空位，记录每一步、耗时、截图和摩擦点（日期选择器出错、交接时人数被重置、Cookie 弹窗、验证码、新标签页/iframe 跳转、纯 JS 引擎）。安全护栏写在代码里，而不只写在提示词里：一旦出现可订结果就停止；出现姓名/邮箱/电话/银行卡/密码表单时，在输入任何内容之前停止；永不点击“支付/确认/结账”，结果页上也不点“预订/选择”；只提交日期和人数搜索表单；只允许访问场所自己的域名和已知预订引擎；每次最多 40 步、4 分钟。由于构建时没有 API 密钥，目前发布的 5 条旅程是基于第二轮人工实测重建的离线回放，并已明确标注；设置 `ANTHROPIC_API_KEY` 后运行 `npm run journeys` 即可替换为实测数据。
- **第三阶段：AI 流量分析（已完成）**：`agentlens traffic` 读取 nginx / Apache / Cloudflare / Vercel 日志，把每次访问分为真人、搜索引擎爬虫、AI 训练爬虫、AI 搜索爬虫、AI 用户触发抓取、AI 代理浏览器和未知/伪造机器人七类。机器人声明会对照各厂商公开的 IP 段验证（不在范围内即判为伪造），支持 Web Bot Auth 签名校验；未声明的云端代理浏览器用启发式规则给出概率并列出理由。报告包含按类别的每日流量、预订漏斗（访问 → 客房/菜单 → 跳转预订引擎 → 确认页）和预订归因（交接 token、确认页、时间窗口三种方法，附置信度）。可选的 2.7 KB 站点脚本不设 Cookie、不做跨站 ID，IP 由自建收集器用每日轮换的盐做哈希；README 中说明了 PDPA 和 GDPR 的注意事项。演示数据为合成数据（SYNTHETIC），基于第二轮代理旅程建模。
- **让 AI 代理也能找到并使用 AgentLens 自己**：站点提供 `llms.txt` 和 JSON 数据，另有只读的 MCP 服务器（`packages/mcp`，已部署在 Cloudflare Workers）。我们让一个完全不了解本项目的 AI 代理在改动前、本地改动后、线上改动后各做一次同样的任务，并逐步记录：线上从 34 步 125 秒降到 14 步 60 秒，但网页搜索仍然搜不到站点。结果和仍然失败的环节见 [docs/agent-discoverability](docs/agent-discoverability/README.md)。
- **路线图**：真实商户试点；推动 SynXis、SevenRooms、TableCheck 等预订引擎在导出数据中回传交接参数。

快速开始：`npm install && npm run dev`，然后打开 http://localhost:3000 。离线演示代理旅程：`npm run demo`。生成 AI 流量演示数据：`npm run traffic:demo`。

## License

[MIT](LICENSE). Venue names and websites belong to their owners. Scan results describe public websites as observed on 6 December 2026 and are not endorsements or criticism of any business.
