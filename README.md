# AgentLens

**Can AI agents actually book with you — and would you even know if they did?**

AgentLens is an open-source scanner, agent journey runner and dashboard that checks hotel and restaurant websites the way an AI agent sees them: whether agents are let in, which **booking engine** sits behind the "Book now" button, whether an agent can read the facts it needs, and what to fix first. A safety-railed agent runner (Phase 2) then tries to reach live availability through the real booking UI. It starts with Singapore: 21 venues, real data, December 2026.

[中文简介](#中文简介) · [Findings](#what-we-found) · [Agent journeys](#phase-2-agent-journeys) · [Journey safety](#how-journey-safety-works) · [Quickstart](#quickstart) · [How it works](#how-it-works) · [Roadmap](#roadmap)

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
- **Venue pages vs brand sites.** Some venues sit on group sites (Paradise Group, COMO Dempsey), so the scan reflects the group's homepage.

## Roadmap

- [x] **Phase 1: Scanner + leaderboard** (this repo). robots rules for AI agents, bot-access probe, booking-engine detection, schema.org, discovery files, a transparent score with a fix list, and a Singapore dashboard.
- [x] **Phase 2: Agent journey runner.** Playwright plus Claude, with code-level safety rails, records steps, time, tokens, screenshots and friction for a concrete request, plus an offline replay mode. Published data is still replays of the 5 manual runs.
- [ ] **Phase 2.1: live benchmark.** Run the live batch on all 21 venues (and repeat runs over time) to turn "known agent path" into a measured, per-engine friction report.
- [ ] **Phase 3: Agent-traffic analytics.** A lightweight site snippet and a server-log analyser that classify sessions as *AI crawler* (GPTBot, PerplexityBot…), *user-triggered fetch* (ChatGPT-User…), *agent browser* (remote-browser fingerprints, interaction timing) or *human*, and attribute bookings to them. This answers "would you even know if they did?"
- [ ] Later: more cities (Bangkok, Tokyo, Sydney), engine-level scorecards for SynXis / SevenRooms / TableCheck, and a GitHub Pages deployment (`NEXT_PUBLIC_BASE_PATH` is already supported).

## 中文简介

**AgentLens：AI 代理真的能在你这里完成预订吗？如果它们做到了，你会知道吗？**

这是一个面向酒店和餐厅（先从新加坡做起）的开源扫描器和排行榜。

- **研究发现（2026 年 12 月实测）**：免费聊天模式的 ChatGPT、Gemini、Perplexity 查询空房/空位 **0/6 成功**。代理模式（Gemini Task、Perplexity Computer）**5/5 成功**，约 45 秒查到实时房价或餐位，靠的是直接操作网站的人类预订界面。Cloudflare 的“代理就绪”分数没能预测结果，21 个网站在 API/MCP 发现上全部 0 分。真正的瓶颈是预订引擎（SynXis、SevenRooms、TableCheck 等）和预订组件里的摩擦：日期选择器重置、交接时人数丢失、弹窗。商家也无法分辨哪些预订来自 AI。
- **扫描器做什么**：检查 robots.txt 对 15 个 AI 爬虫和代理的规则，比较“浏览器 UA”和“声明身份的 AI 代理 UA”的访问差异（识别 Cloudflare、Akamai、Imperva 拦截），**识别预订引擎**（核心差异化功能），检查 schema.org 结构化数据、llms.txt、Markdown 和站点地图，最后给出一个透明的评分和改进清单。评分偏重“代理能否走到实时空房这一步”：访问和预订两项占 65 分。
- **扫描结果**：21 家中 15 家能从官网找到在线预订引擎，7 家用的是我们亲眼看到代理成功操作过的引擎。3 家对脚本请求全面设防，3 家的 robots.txt 屏蔽了代理会访问的预订链接。只有 1 家声明了 `ReserveAction`。
- **抓取伦理**：每个网站最多 8 个 GET 请求，遵守 robots.txt，从不提交表单、不下单、不发送任何个人信息。
- **第二阶段：代理旅程（已完成）**：Playwright + Claude 代理从官网出发，尝试查询具体需求（如“2 位成人，12 月 20–22 日”）的实时空房/空位，记录每一步、耗时、截图和摩擦点（日期选择器出错、交接时人数被重置、Cookie 弹窗、验证码、新标签页/iframe 跳转、纯 JS 引擎）。安全护栏写在代码里，而不只写在提示词里：一旦出现可订结果就停止；出现姓名/邮箱/电话/银行卡/密码表单时，在输入任何内容之前停止；永不点击“支付/确认/结账”，结果页上也不点“预订/选择”；只提交日期和人数搜索表单；只允许访问场所自己的域名和已知预订引擎；每次最多 40 步、4 分钟。由于构建时没有 API 密钥，目前发布的 5 条旅程是基于第二轮人工实测重建的离线回放，并已明确标注；设置 `ANTHROPIC_API_KEY` 后运行 `npm run journeys` 即可替换为实测数据。
- **路线图**：第三阶段做“代理流量分析”（区分 AI 爬虫、代理浏览器和真人会话，并把预订归因到 AI）。

快速开始：`npm install && npm run dev`，然后打开 http://localhost:3000 。离线演示代理旅程：`npm run demo`。

## License

[MIT](LICENSE). Venue names and websites belong to their owners. Scan results describe public websites as observed on 6 December 2026 and are not endorsements or criticism of any business.
