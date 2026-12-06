import type { Metadata } from "next";

export const metadata: Metadata = { title: "Methodology" };

const ROWS = [
  ["Access", "访问", 30, "Homepage loads for a self-declared AI agent (15) · robots.txt lets user-triggered agents in — ChatGPT-User, Perplexity-User, Claude-User (10) · AI search crawlers allowed (5). Training-crawler opt-outs are shown but never penalised."],
  ["Booking", "预订", 35, "An online booking engine is reachable from the site (15) · the engine is one where we have watched agents reach availability — SynXis, SevenRooms, TableCheck (10; other known engines 7; custom engines 5) · booking URLs are not disallowed in robots.txt (10)."],
  ["Facts", "信息", 25, "schema.org Hotel / Restaurant entity (8) · address, opening hours, price range, phone (7) · acceptsReservations and a ReserveAction (10)."],
  ["Discovery", "发现", 10, "llms.txt (4) · Markdown via Accept: text/markdown (3) · XML sitemap (3)."],
] as const;

export default function Methodology() {
  return (
    <div className="wrap">
      <div className="hero" style={{ paddingBottom: 8 }}>
        <div className="eyebrow">How the score works</div>
        <h1>Weighted toward one question: can an agent reach availability?</h1>
        <div className="zh-line">评分围绕一个问题：AI 代理能否走到“查看实时空房/空位”这一步？</div>
        <p className="lede">
          AgentLens is not a copy of any vendor&apos;s readiness score. Our field test showed that discovery files barely predicted
          whether an agent could book, while bot walls and booking engines decided everything — so 65 of 100 points go to access
          and booking.
        </p>
      </div>
      <section className="block">
        <div className="card table-wrap">
          <table className="plain">
            <thead>
              <tr>
                <th>Category</th>
                <th>Points</th>
                <th>What is checked</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map(([en, zh, pts, what]) => (
                <tr key={en}>
                  <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                    {en} <span className="zh">{zh}</span>
                  </td>
                  <td className="tnum">{pts}</td>
                  <td style={{ color: "var(--ink-2)" }}>{what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="block prose">
        <h2>Grades</h2>
        <p>A ≥ 80 Agent-ready · B ≥ 60 Agent-reachable · C ≥ 40 Partially ready · D ≥ 20 Hard for agents · E &lt; 20 Invisible to agents.</p>
        <h2>Walled-off sites get partial credit</h2>
        <p>
          When both our browser-UA and AI-agent requests are blocked or challenged, the site gets 6 of 15 access points rather
          than zero: Marina Bay Sands blocked automated scanners in round 1 but Gemini Task still reached live rates through a real
          remote browser. Content checks cannot run on a walled site, so its score reflects what an agent can <em>verify</em>, not
          what a human can do.
        </p>
        <h2>How we crawl</h2>
        <ul>
          <li>At most 8 GET requests per site, 400 ms apart, 12 s timeout, identified as <code>AgentLens/0.1</code>.</li>
          <li>Only the homepage and well-known files (robots.txt, llms.txt, sitemap) are fetched unconditionally; the one reservation page is fetched only if robots.txt allows it.</li>
          <li>The bot-access probe compares a desktop-browser UA with a UA that openly declares an AI agent. We never impersonate a real vendor&apos;s agent.</li>
          <li>No form is ever submitted, no booking is made, no personal data is sent.</li>
        </ul>
        <h2>Known limits</h2>
        <ul>
          <li>Static HTML only: engines injected purely by client-side JavaScript can be missed (Phase 2 adds a real browser).</li>
          <li>Bot walls that fingerprint TLS may treat our scanner differently from a real browser — &ldquo;walled off&rdquo; means walled off to scripts.</li>
          <li>&ldquo;Agent path proven&rdquo; is based on five manual runs in December 2026, not a benchmark.</li>
        </ul>
      </section>
    </div>
  );
}
