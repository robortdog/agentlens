# AgentLens

**Can AI agents actually book with you — and would you even know if they did?**

AgentLens is an open-source scanner and dashboard that checks hotel and restaurant websites the way an AI agent sees them: whether agents are let in, which **booking engine** sits behind the "Book now" button, whether an agent can read the facts it needs, and what to fix first. It starts with Singapore: 21 venues, real data, December 2026.

[中文简介](#中文简介) · [Findings](#what-we-found) · [Quickstart](#quickstart) · [How it works](#how-it-works) · [Roadmap](#roadmap)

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

The two scores measure different things. Capella tops the Cloudflare scan and an agent booked it fine, but it ranks low here because a Cloudflare challenge stops scripted agents from verifying anything. Marina Bay Sands failed the Cloudflare scan but scores 77 here. Neither score replaces actually running an agent, and that is why Phase 2 exists.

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
npm run check         # lint + typecheck + unit tests (offline fixtures, no network)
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
packages/scanner/    CLI + library: checks/, score.ts, scan.ts, batch.ts; test/ with HTML/robots fixtures
apps/web/            Next.js dashboard (static export, light/dark, EN + 中文 labels)
data/                sg-venues.csv seed list and results/ from the latest batch run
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
- It **never** submits a form, makes a reservation or sends personal data. Phase 1 needs no API keys.

## Known limitations

- **Static HTML only.** Engines injected purely by client-side JavaScript can be missed (Din Tai Fung, Ya Kun). Phase 2 adds a real browser.
- **TLS and bot fingerprinting.** Sites like Capella and Shangri-La challenge *any* scripted request, so "walled off" means walled off to scripts. Real agent browsers may still get through, as Marina Bay Sands showed.
- **"Known agent path" rests on 5 manual runs** from December 2026, not on a benchmark.
- **Point-in-time results.** Sites change. Marina Bay Sands timed out for scripts on one run and answered on the next.
- **Venue pages vs brand sites.** Some venues sit on group sites (Paradise Group, COMO Dempsey), so the scan reflects the group's homepage.

## Roadmap

- [x] **Phase 1: Scanner + leaderboard** (this repo). robots rules for AI agents, bot-access probe, booking-engine detection, schema.org, discovery files, a transparent score with a fix list, and a Singapore dashboard.
- [ ] **Phase 2: Agent journey runner.** Playwright plus an LLM agent (key read from env) tries "check availability for 2 adults, 20–22 Dec" on each venue and records the journey: steps, time, tokens, and friction events such as date-picker resets, guest counts lost on handover, pop-ups, captchas and login walls. It **stops before any personal-data field**, and the result is a per-engine friction report. That turns "known agent path" from 5 manual runs into a measured benchmark.
- [ ] **Phase 3: Agent-traffic analytics.** A lightweight site snippet and a server-log analyser that classify sessions as *AI crawler* (GPTBot, PerplexityBot…), *user-triggered fetch* (ChatGPT-User…), *agent browser* (remote-browser fingerprints, interaction timing) or *human*, and attribute bookings to them. This answers "would you even know if they did?"
- [ ] Later: more cities (Bangkok, Tokyo, Sydney), engine-level scorecards for SynXis / SevenRooms / TableCheck, and a GitHub Pages deployment (`NEXT_PUBLIC_BASE_PATH` is already supported).

## 中文简介

**AgentLens：AI 代理真的能在你这里完成预订吗？如果它们做到了，你会知道吗？**

这是一个面向酒店和餐厅（先从新加坡做起）的开源扫描器和排行榜。

- **研究发现（2026 年 12 月实测）**：免费聊天模式的 ChatGPT、Gemini、Perplexity 查询空房/空位 **0/6 成功**。代理模式（Gemini Task、Perplexity Computer）**5/5 成功**，约 45 秒查到实时房价或餐位，靠的是直接操作网站的人类预订界面。Cloudflare 的“代理就绪”分数没能预测结果，21 个网站在 API/MCP 发现上全部 0 分。真正的瓶颈是预订引擎（SynXis、SevenRooms、TableCheck 等）和预订组件里的摩擦：日期选择器重置、交接时人数丢失、弹窗。商家也无法分辨哪些预订来自 AI。
- **扫描器做什么**：检查 robots.txt 对 15 个 AI 爬虫和代理的规则，比较“浏览器 UA”和“声明身份的 AI 代理 UA”的访问差异（识别 Cloudflare、Akamai、Imperva 拦截），**识别预订引擎**（核心差异化功能），检查 schema.org 结构化数据、llms.txt、Markdown 和站点地图，最后给出一个透明的评分和改进清单。评分偏重“代理能否走到实时空房这一步”：访问和预订两项占 65 分。
- **扫描结果**：21 家中 15 家能从官网找到在线预订引擎，7 家用的是我们亲眼看到代理成功操作过的引擎。3 家对脚本请求全面设防，3 家的 robots.txt 屏蔽了代理会访问的预订链接。只有 1 家声明了 `ReserveAction`。
- **抓取伦理**：每个网站最多 8 个 GET 请求，遵守 robots.txt，从不提交表单、不下单、不发送任何个人信息。
- **路线图**：第二阶段做“代理旅程测试器”（Playwright + LLM 代理实际尝试查空房，记录摩擦点，在填写个人信息前停止）；第三阶段做“代理流量分析”（区分 AI 爬虫、代理浏览器和真人会话，并把预订归因到 AI）。

快速开始：`npm install && npm run dev`，然后打开 http://localhost:3000 。

## License

[MIT](LICENSE). Venue names and websites belong to their owners. Scan results describe public websites as observed on 6 December 2026 and are not endorsements or criticism of any business.
