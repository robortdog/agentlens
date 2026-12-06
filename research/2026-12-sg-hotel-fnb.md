# Can AI agents book a Singapore hotel or restaurant? — field test, December 2026

Two rounds of manual testing on 5 December 2026. Round 1 scanned 21 Singapore hotel and
restaurant websites with Cloudflare's agent-readiness checker and asked three mainstream chat
assistants to check availability. Round 2 repeated the availability task with AI **agent modes**
that drive a real browser.

**Stop rule for every test:** no personal or card details were entered and nothing was
submitted. Every agent was told to stop before the guest-details / confirmation step.

## Headline numbers

| | Result |
|---|---|
| Sites scanned for agent readiness | 21 (11 hotels, 10 restaurants) |
| Sites at Level 1 (~25/100) or below | 16 of the 17 sites that could be scored (Capella, L4, is the exception); 4 scans failed |
| Sites exposing API / MCP / agent-skill discovery | **0 of 21** (everyone 0/5) |
| Sites serving Markdown to agents | 1 (Capella) |
| Chat-mode AIs reaching live availability | **0 of 6** |
| Agent-mode AIs reaching live availability | **5 of 5** |
| Did the readiness score predict agent success? | **No** — an L1 site and a site that blocks scanners worked as well as the L4 site |

## A. Agent-readiness scan (isitagentready.com, default checks; commerce not checked)

| Type | Site | Score | Level | Notes |
|---|---|---|---|---|
| Hotel | capellahotels.com | 38 | L4 Agent-Integrated | Only site serving Markdown to agents |
| Hotel | fullertonhotels.com | 25 | L1 | |
| Hotel | raffles.com | 25 | L1 | robots.txt disallows /booking/ |
| Hotel | mandarinoriental.com | 25 | L1 | |
| Hotel | hotel81.com.sg (→ wwhotels.com) | 25 | L1 | |
| Hotel | yotel.com | 25 | L1 | |
| Hotel | goodwoodparkhotel.com | 25 | L1 | |
| Hotel | shangri-la.com | 23 | L1 | |
| Hotel | panpacific.com (incl. PARKROYAL COLLECTION) | 17 | L0 Not Ready | |
| Hotel | marinabaysands.com | — | scan failed (520) | Blocks automated requests |
| Hotel | hotelfortcanning.com | — | scan failed (530) | |
| Restaurant | burntends.com.sg | 33 | L1 | |
| Restaurant | odetterestaurant.com | 33 | L1 | |
| Restaurant | paradisegp.com | 33 | L1 | |
| Restaurant | comodempsey.sg (Candlenut) | 33 | L1 | |
| Restaurant | jumboseafood.com.sg | 25 | L1 | |
| Restaurant | dintaifung.com.sg | 25 | L1 | |
| Restaurant | longbeachseafood.com.sg | 25 | L1 | |
| Restaurant | pscafe.com | 25 | L1 | |
| Restaurant | yakun.com (→ app.yakun.com) | 0 | L0 | No robots.txt / sitemap |
| Restaurant | lesamis.com.sg | — | scan failed (404) | |

Common gaps: every scanned site scored 0/5 on API / Auth / MCP / Skill discovery; only Capella
supports Markdown content negotiation; none advertises agent commerce.

## B. Round 1 — chat mode (free tiers, default chat)

Tasks: (1) The Fullerton Hotel, 2 adults, 20–22 Dec 2026. (2) Burnt Ends, 2 pax, Sunday 20 Dec 2026, 19:30.

| AI | Hotel | Restaurant |
|---|---|---|
| ChatGPT (Free) | Could not check availability; gave official site / phone; cited Booking.com | Queried its built-in reservation provider: Burnt Ends "not searchable"; did **not** notice the restaurant is closed on Sundays |
| Gemini (Chat) | Cannot operate booking sites; listed room types; pointed to official site + Booking.com / Agoda | Cannot operate booking sites; correctly flagged the Sunday closure; pointed to the official reservations page |
| Perplexity (Free) | Tried its connected booking tools (eSky, Blueground, tours) — none covers single hotel rooms; read the Fullerton site well (best-rate guarantee, offers) | No dining tool connected; correctly flagged the Sunday closure; pointed to the official page |

**Result: 0 of 6 attempts reached availability.** Every assistant ended with "go and do it yourself".

Takeaways:

- The bottleneck is not *reading* the website — the assistants read Fullerton and Burnt Ends fine — it is the lack of **actionable booking endpoints**. Assistants look for an integrated reservation tool and find none for these merchants.
- ChatGPT and Perplexity already have reservation / booking tool slots. Merchants that are not in those inventories are invisible at the action step; OTAs get mentioned as the fallback.

## C. Round 2 — agent modes

Gemini Task mode (remote browser, "Allow once") and Perplexity Computer (cloud desktop, free
credits). Same stop rule. ChatGPT agent was not tested (free account).

| Agent | Venue | Booking engine | Result |
|---|---|---|---|
| Perplexity Computer | Capella (scan L4, 38) | SynXis (be.synxis.com) | Reached the live room list: 10 room types with prices (from SGD 2,300/night). Glitch: adult count reset 2 → 1 on handover; the agent fixed it. ~42 s |
| Perplexity Computer | Fullerton (scan L1, 25) | secure.fullertonhotels.com | Reached the live room list: 14+ rooms (from SGD 490/night). Glitch: date-picker range reset, cookie banner. ~45 s |
| Perplexity Computer | JUMBO Seafood Riverside (scan L1, 25) | TableCheck | 4 pax Fri 18 Dec 7 pm full; listed alternative slots 3:45–9:30 pm. No login / captcha. ~43 s |
| Gemini Task | Odette (scan L1, 33) | SevenRooms | 7:30 pm Sat 19 Dec unavailable; offered 12:15 / 12:45 lunch + waitlist |
| Gemini Task | Marina Bay Sands (scan **failed**, blocks scanners) | MBS own engine | Reached the live room list: 7 room types (from USD 950/night). No blocker |

**Result: 5 of 5 reached live availability**; every one stopped one click before the guest-details form.

## What it means

1. **Agent modes book by operating the human UI.** The readiness score did not predict success: an L1 site and a site that blocks the scanner worked as well as the L4 site.
2. **Friction lives in the booking widgets** — date pickers, guest counts lost on handover, pop-ups, cookie banners. It costs time and tokens, and risks a wrong booking.
3. **The real chokepoints are the booking engines** — SynXis, SevenRooms, TableCheck. Making one engine agent-friendly covers many merchants at once.
4. **Merchants can't tell.** These agent sessions run in Google / Perplexity remote browsers and look like humans. Merchants almost certainly cannot tell AI-driven bookings apart — an attribution and analytics gap.
5. **Chat mode vs agent mode: 0/6 vs 5/5.** Most people still use chat mode, so "the AI couldn't book" remains the common experience today.

## How this shaped AgentLens

- The AgentLens score is weighted toward *"can an agent get to availability"* (access + booking = 65 of 100 points), not toward discovery files.
- **Booking-engine detection** is the core differentiator, because engines are where agents succeed or stumble.
- Scanner blocks are reported but scored as *partial*, because Marina Bay Sands showed real agent browsers can still get through.
- Phase 2 (agent journey runner) and Phase 3 (agent-traffic analytics) follow directly from takeaways 2 and 4.

## Limits of this study

Single day, free tiers, one task per venue in round 2, manual observation. Prices and availability
were as displayed on 5 December 2026. Not tested: ChatGPT agent, paid tiers, more merchants.
