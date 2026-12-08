import Link from "next/link";
import type { Metadata } from "next";
import { AGENT_MODE, CHAT_MODE, TAKEAWAYS } from "@/lib/research";
import { ACCESS_LABEL, engineLabel, loadResults } from "@/lib/data";
import { loadJourney, loadJourneyIndex } from "@/lib/journeys";
import { FrictionBadges, OutcomeChip, ReplayTag } from "@/components/Journey";
import { StatusChip } from "@/components/ui";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta({
  title: "Research",
  description:
    "Field test, 5 Dec 2026: free chat-mode AI assistants reached availability on 0 of 6 Singapore hotel and restaurant tasks; agent modes reached it on 5 of 5. The readiness score did not predict the outcome.",
  path: "/research/",
});

function Pips({ yes, total }: { yes: number; total: number }) {
  return (
    <div className="pips" role="img" aria-label={`${yes} of ${total} reached availability`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`pip ${i < yes ? "yes" : "no"}`} aria-hidden="true">
          {i < yes ? "✓" : "✕"}
        </span>
      ))}
    </div>
  );
}

function ScoreVsJourney() {
  const results = new Map(loadResults().map((r) => [r.venue!.slug, r]));
  const rows = loadJourneyIndex()
    .map((j) => ({ j, t: loadJourney(j.slug)!, r: results.get(j.slug) }))
    .filter((x) => x.r)
    .sort((a, b) => b.r!.score.total - a.r!.score.total);
  if (!rows.length) return null;
  const reached = rows.filter((x) => x.j.outcome === "reached_availability");
  const scores = reached.map((x) => x.r!.score.total);
  const lo = Math.min(...scores);
  const hi = Math.max(...scores);
  return (
    <section className="block">
      <div className="section-head">
        <div>
          <h2>
            Scanner score vs agent journey <span className="zh">扫描评分 vs 代理旅程</span>
          </h2>
          <p>
            {reached.length} of {rows.length} journeys reached live availability, on sites scoring from {lo} to {hi} on the AgentLens
            scan. A low or failed scan does not mean an agent cannot book — a walled site can still be operable in a real browser.
            What varies is the friction on the way.
          </p>
        </div>
      </div>
      <div className="card table-wrap">
        <table className="plain">
          <thead>
            <tr>
              <th>Venue</th>
              <th>Scan score</th>
              <th>Scanner saw</th>
              <th>Bot access (scripts)</th>
              <th>Journey</th>
              <th>Friction on the way</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ j, t, r }) => {
              const access = ACCESS_LABEL[r!.access.verdict];
              return (
                <tr key={j.slug}>
                  <td>
                    <Link href={`/journeys/${j.slug}/`}>{j.name}</Link> {j.mode === "replay" && <ReplayTag />}
                  </td>
                  <td className="tnum">
                    {r!.score.total} ({r!.score.grade})
                  </td>
                  <td>{engineLabel(r!)}</td>
                  <td>
                    <StatusChip tone={access.tone}>{access.en}</StatusChip>
                  </td>
                  <td>
                    <OutcomeChip outcome={j.outcome} short />
                    <div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 4 }}>via {t.engineHost ?? t.venue.host}</div>
                  </td>
                  <td>
                    <FrictionBadges kinds={j.friction} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function Research() {
  return (
    <div className="wrap">
      <div className="hero" style={{ paddingBottom: 8 }}>
        <div className="eyebrow">Field test · 5 December 2026 · Singapore</div>
        <h1>Chat mode 0/6. Agent mode 5/5.</h1>
        <div className="zh-line">聊天模式 0/6，代理模式 5/5 —— AI 能读懂网站，却卡在预订这一步。</div>
        <p className="lede">
          We asked mainstream AI assistants to check availability at Singapore hotels and restaurants, then repeated the task
          with agent modes that drive a real browser. Nobody entered personal data; every run stopped before the guest-details
          form.
        </p>
      </div>

      <section className="block compare">
        <div className="card card-pad">
          <h3>
            Round 1 · Chat mode <span className="zh">聊天模式</span>
          </h3>
          <div className="big">0 / 6</div>
          <Pips yes={0} total={6} />
          <p style={{ color: "var(--ink-2)", margin: 0, fontSize: 14 }}>
            ChatGPT, Gemini and Perplexity (free tiers) read the sites fine but had no tool that could check a room or a table.
            Every one ended with &ldquo;book it yourself&rdquo;.
          </p>
        </div>
        <div className="card card-pad">
          <h3>
            Round 2 · Agent mode <span className="zh">代理模式</span>
          </h3>
          <div className="big">5 / 5</div>
          <Pips yes={5} total={5} />
          <p style={{ color: "var(--ink-2)", margin: 0, fontSize: 14 }}>
            Gemini Task and Perplexity Computer reached live rooms and tables in ~45 seconds by operating the human booking UI —
            on SynXis, SevenRooms, TableCheck and two in-house engines.
          </p>
        </div>
      </section>

      <section className="block">
        <div className="section-head">
          <div>
            <h2>
              Round 2 — what the agents saw <span className="zh">代理实测</span>
            </h2>
            <p>Readiness score did not predict success: the L4 site, L1 sites and a scanner-blocking site all worked.</p>
          </div>
        </div>
        <div className="card table-wrap">
          <table className="plain">
            <thead>
              <tr>
                <th>Venue</th>
                <th>Agent</th>
                <th>Readiness scan</th>
                <th>Booking engine</th>
                <th>Result</th>
                <th>Friction</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {AGENT_MODE.map((a) => (
                <tr key={a.venue}>
                  <td>
                    <Link href={`/venue/${a.slug}/`}>{a.venue}</Link>
                  </td>
                  <td>{a.agent}</td>
                  <td className="tnum">{a.readiness}</td>
                  <td>{a.engine}</td>
                  <td>{a.result}</td>
                  <td>{a.friction}</td>
                  <td className="tnum">{a.time}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ScoreVsJourney />

      <section className="block">
        <div className="section-head">
          <div>
            <h2>
              Round 1 — chat assistants <span className="zh">聊天助手</span>
            </h2>
            <p>Tasks: The Fullerton, 2 adults, 20–22 Dec · Burnt Ends, 2 pax, Sun 20 Dec 19:30 (closed on Sundays).</p>
          </div>
        </div>
        <div className="card table-wrap">
          <table className="plain">
            <thead>
              <tr>
                <th>AI</th>
                <th>Hotel task</th>
                <th>Restaurant task</th>
              </tr>
            </thead>
            <tbody>
              {CHAT_MODE.map((c) => (
                <tr key={c.ai}>
                  <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{c.ai}</td>
                  <td>{c.hotel}</td>
                  <td>{c.restaurant}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="block">
        <div className="section-head">
          <div>
            <h2>
              Five takeaways <span className="zh">五点结论</span>
            </h2>
          </div>
        </div>
        <div className="takeaways">
          {TAKEAWAYS.map((t, i) => (
            <div className="card card-pad" key={t.title}>
              <div className="num">0{i + 1}</div>
              <h3>{t.title}</h3>
              <div className="zh">{t.zh}</div>
              <p>{t.body}</p>
            </div>
          ))}
        </div>
        <p style={{ color: "var(--ink-3)", fontSize: 13, marginTop: 18 }}>
          Full write-up with the 21-site readiness table: <code>research/2026-12-sg-hotel-fnb.md</code>. Limits: single day, free
          tiers, one task per venue in round 2, manual observation.
        </p>
      </section>
    </div>
  );
}
