/** Findings from the Dec 2026 field test (research/2026-12-sg-hotel-fnb.md), as structured data. */

export const HEADLINE = [
  { value: "0/6", label: "Chat-mode attempts that reached availability", zh: "聊天模式查到空房/空位", tone: "critical" as const },
  { value: "5/5", label: "Agent-mode attempts that reached live availability", zh: "代理模式查到实时空房/空位", tone: "good" as const },
  { value: "0/21", label: "Sites exposing API / MCP / agent-skill discovery", zh: "提供 API/MCP 发现的网站", tone: "critical" as const },
  { value: "1/21", label: "Sites serving Markdown to agents", zh: "向代理提供 Markdown 的网站", tone: "warning" as const },
];

export const CHAT_MODE = [
  {
    ai: "ChatGPT (Free)",
    hotel: "Could not check availability; gave official site / phone; cited Booking.com",
    restaurant: "Queried its built-in reservation provider: Burnt Ends “not searchable”; missed that the restaurant is closed on Sundays",
  },
  {
    ai: "Gemini (Chat)",
    hotel: "Cannot operate booking sites; listed room types; pointed to official site + Booking.com / Agoda",
    restaurant: "Cannot operate booking sites; correctly flagged the Sunday closure; pointed to the reservations page",
  },
  {
    ai: "Perplexity (Free)",
    hotel: "Tried its connected booking tools (eSky, Blueground, tours) — none covers single hotel rooms; read the site well",
    restaurant: "No dining tool connected; correctly flagged the Sunday closure; pointed to the official page",
  },
];

export const AGENT_MODE = [
  { agent: "Perplexity Computer", venue: "Capella", slug: "capella-singapore", readiness: "L4 · 38", engine: "SynXis", result: "Live room list — 10 room types from SGD 2,300/night", friction: "Adult count reset 2 → 1 on handover (agent fixed it)", time: "~42 s" },
  { agent: "Perplexity Computer", venue: "The Fullerton", slug: "fullerton-hotel", readiness: "L1 · 25", engine: "secure.fullertonhotels.com", result: "Live room list — 14+ rooms from SGD 490/night", friction: "Date-picker range reset; cookie banner", time: "~45 s" },
  { agent: "Perplexity Computer", venue: "JUMBO Seafood Riverside", slug: "jumbo-seafood", readiness: "L1 · 25", engine: "TableCheck", result: "Fri 18 Dec 7 pm full; alternative slots 3:45–9:30 pm", friction: "None — no login or captcha", time: "~43 s" },
  { agent: "Gemini Task", venue: "Odette", slug: "odette", readiness: "L1 · 33", engine: "SevenRooms", result: "Sat 19 Dec 7:30 pm unavailable; offered 12:15 / 12:45 lunch + waitlist", friction: "—", time: "—" },
  { agent: "Gemini Task", venue: "Marina Bay Sands", slug: "marina-bay-sands", readiness: "Scan failed", engine: "MBS own engine", result: "Live room list — 7 room types from USD 950/night", friction: "None", time: "—" },
];

export const TAKEAWAYS = [
  { title: "Agents book by operating the human UI", zh: "代理通过操作人类界面完成预订", body: "Readiness scores did not predict success: an L1 site and a site that blocks scanners worked as well as the L4 site." },
  { title: "Friction lives in booking widgets", zh: "摩擦在预订组件里", body: "Date pickers, guest counts lost on handover, pop-ups and cookie banners cost time and tokens — and risk a wrong booking." },
  { title: "Booking engines are the chokepoint", zh: "预订引擎是关键节点", body: "SynXis, SevenRooms and TableCheck sit behind many merchants. Fix one engine and you fix many venues at once." },
  { title: "Merchants can't tell", zh: "商家无法分辨", body: "Agent sessions run in Google / Perplexity remote browsers and look human. AI-driven bookings are invisible in analytics." },
  { title: "Chat mode is still the default", zh: "聊天模式仍是主流", body: "0/6 vs 5/5. Most people use chat mode today, so “the AI couldn't book” is still the common experience." },
];
