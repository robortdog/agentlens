import Link from "next/link";
import type { Metadata } from "next";
import { TrafficChart } from "@/components/TrafficChart";
import { AI, CLASS, CLASSES, STEP, aiSessions, fmtDate, loadTrafficIndex, loadTrafficReport, money, pct } from "@/lib/traffic";
import { FUNNEL_STEPS } from "@traffic/types";

export function generateStaticParams() {
  return loadTrafficIndex().reports.map((r) => ({ slug: r.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  return { title: `AI traffic · ${loadTrafficReport(slug)?.meta.site ?? slug}` };
}

const METHOD: Record<string, string> = { token: "Handoff token", confirmation: "Confirmation hit", "time-window": "Time window", none: "No match" };
const VERIF: Record<string, string> = { verified: "verified", signed: "signed (unchecked)", unverifiable: "unverifiable", spoofed: "spoofed", "n/a": "—" };
const KIND: Record<string, string> = {
  "agent-declared": "Agent browser, declared (Claude-Agent, Google-Agent)",
  "agent-signed": "Agent browser, Web Bot Auth signed",
  "agent-forged": "Forged Web Bot Auth signature",
  "agent-undeclared": "Agent browser, undeclared (round-2 style)",
  "agent-headless": "Headless automation",
  "local-agent": "Agent in the visitor's own browser",
  human: "Person",
  "ai-referred": "Person arriving from an AI answer",
  crawler: "Vendor crawler",
  fetcher: "User-triggered AI fetcher",
  spoof: "Spoofed vendor bot",
  "other-bot": "Script / SEO bot",
};

export default async function TrafficSite({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = loadTrafficReport(slug);
  if (!r) return <div className="wrap">Not found.</div>;
  const type = r.meta.siteType;
  const total = r.meta.sessions;
  const ai = aiSessions(r);
  const a = r.attribution;
  const aiBookings = AI.reduce((n, c) => n + (a?.byClass[c].bookings ?? 0), 0);
  const aiValue = AI.reduce((n, c) => n + (a?.byClass[c].value ?? 0), 0);
  const spoofSessions = r.spoofs.reduce((n, s) => n + s.sessions, 0);
  const series = AI.map((c) => ({ key: c, label: CLASS[c].short, color: CLASS[c].color }));
  const rows = r.byDay.map((d) => ({ date: d.date, values: Object.fromEntries(AI.map((c) => [c, d[c]])) }));

  return (
    <div className="wrap">
      <div className="crumbs">
        <Link href="/traffic/">AI traffic</Link> / {r.meta.site}
      </div>
      <div className="hero" style={{ paddingTop: 16, paddingBottom: 8 }}>
        <div className="eyebrow">{type === "hotel" ? "Hotel" : "Restaurant"} · {r.meta.format} logs · {fmtDate(r.meta.from)} – {fmtDate(r.meta.to)}</div>
        <h1>{r.meta.site}</h1>
        {r.meta.synthetic && (
          <div className="synthetic-banner" role="note">
            <b>SYNTHETIC</b>
            <span>
              Fictional venue, generated logs ({r.meta.input}). Numbers show what the report looks like, not what real sites see. 合成数据。
            </span>
          </div>
        )}
        <div className="tiles">
          <div className="tile">
            <div className="v">{pct(ai, total)}</div>
            <div className="l">
              of {total.toLocaleString()} sessions are AI ({ai})<span className="zh">AI 会话占比</span>
            </div>
          </div>
          <div className="tile">
            <div className="v">
              <span className="dot" style={{ background: "var(--c-agent)" }} aria-hidden="true" />
              {r.classes.ai_agent_browser.sessions}
            </div>
            <div className="l">
              agent-browser sessions · {r.possibleAgents} more “possible”<span className="zh">AI 代理浏览器会话</span>
            </div>
          </div>
          <div className="tile">
            <div className="v">
              <span className="dot tone-critical" aria-hidden="true" />
              {spoofSessions}
            </div>
            <div className="l">
              sessions faking a vendor bot<span className="zh">伪造机器人身份</span>
            </div>
          </div>
          <div className="tile">
            <div className="v">{a ? `${+aiBookings.toFixed(1)}/${a.bookings}` : "—"}</div>
            <div className="l">
              bookings credited to AI{aiValue ? ` · ${money(aiValue)}` : ""}<span className="zh">AI 带来的预订</span>
            </div>
          </div>
        </div>
      </div>

      <section className="block">
        <div className="section-head">
          <div>
            <h2>
              AI sessions per day <span className="zh">每日 AI 会话</span>
            </h2>
            <p>People, search engines and other bots are in the funnel table below. Hover a day for its numbers.</p>
          </div>
        </div>
        <div className="card">
          <div style={{ padding: "16px 16px 0" }}>
            <div className="legend">
              {series.map((s) => (
                <span key={s.key}>
                  <span className="swatch" style={{ background: s.color }} />
                  {s.label}
                </span>
              ))}
            </div>
          </div>
          <TrafficChart rows={rows} series={series} />
        </div>
      </section>

      <section className="block">
        <div className="section-head">
          <div>
            <h2>
              Funnel by class <span className="zh">各类流量的预订漏斗</span>
            </h2>
            <p>Sessions reaching each step; bars are the share of that class&apos;s sessions. Bookings are fractional when one booking matches several sessions.</p>
          </div>
        </div>
        <div className="card table-wrap">
          <table className="board static">
            <thead>
              <tr>
                <th>Class</th>
                <th className="num">Sessions</th>
                {FUNNEL_STEPS.map((s) => (
                  <th key={s} className={s === "landing" ? "hide-sm" : undefined}>
                    {STEP[s][type]}
                    <span className="zh">{STEP[s].zh}</span>
                  </th>
                ))}
                <th className="num">Bookings</th>
              </tr>
            </thead>
            <tbody>
              {CLASSES.map((c) => (
                <tr key={c}>
                  <td style={{ whiteSpace: "nowrap", fontWeight: 600 }}>
                    <span className="swatch" style={{ background: CLASS[c].color }} />
                    {CLASS[c].en}
                  </td>
                  <td className="num">
                    {r.classes[c].sessions} <small className="muted-text">{pct(r.classes[c].sessions, total)}</small>
                  </td>
                  {FUNNEL_STEPS.map((s) => {
                    const v = r.funnel[c][s];
                    const base = r.classes[c].sessions || 1;
                    return (
                      <td key={s} className={s === "landing" ? "hide-sm" : undefined}>
                        <div className="funnel-cell" title={`${v} of ${r.classes[c].sessions}`}>
                          <div className="track">
                            <div className="fill" style={{ width: `${(v / base) * 100}%`, background: CLASS[c].color }} />
                          </div>
                          <span className="v">{v}</span>
                        </div>
                      </td>
                    );
                  })}
                  <td className="num">{a ? +a.byClass[c].bookings.toFixed(2) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {r.aiReferrals.length > 0 && (
          <p style={{ color: "var(--ink-2)", fontSize: 14, marginTop: 12 }}>
            <b>People arriving from AI answers</b> (counted as human): {r.aiReferrals.map((x) => `${x.source} ${x.sessions} (${x.handoffs} to booking)`).join(" · ")}.
          </p>
        )}
      </section>

      {a && (
        <section className="block">
          <div className="section-head">
            <div>
              <h2>
                Booking attribution <span className="zh">预订归因</span>
              </h2>
              <p>
                {a.bookings} bookings from the engine export · {a.attributed} matched to a visit. Token = the engine echoed the handoff
                token (high confidence); confirmation = a thank-you-page hit within 10 min; time window = a handoff to the same engine up to 45
                min before (low confidence, split between candidates).
              </p>
            </div>
          </div>
          <div className="grid-2">
            <div className="card table-wrap">
              <table className="plain">
                <thead>
                  <tr>
                    <th>Class</th>
                    <th className="num" style={{ textAlign: "right" }}>Bookings</th>
                    <th className="num" style={{ textAlign: "right" }}>High-confidence</th>
                    <th className="num" style={{ textAlign: "right" }}>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {[...CLASSES, "unattributed" as const]
                    .filter((c) => a.byClass[c].bookings > 0)
                    .map((c) => (
                      <tr key={c}>
                        <td>
                          {c === "unattributed" ? (
                            "Unattributed (phone, walk-in, no match)"
                          ) : (
                            <>
                              <span className="swatch" style={{ background: CLASS[c].color }} />
                              {CLASS[c].en}
                            </>
                          )}
                        </td>
                        <td className="tnum" style={{ textAlign: "right" }}>{+a.byClass[c].bookings.toFixed(2)}</td>
                        <td className="tnum" style={{ textAlign: "right" }}>{c === "unattributed" ? "—" : +a.byClass[c].highConfidence.toFixed(2)}</td>
                        <td className="tnum" style={{ textAlign: "right" }}>{money(a.byClass[c].value)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <div className="card card-pad">
              <h3 style={{ fontSize: 15, marginBottom: 10 }}>How each booking was matched</h3>
              <div className="cat-bars">
                {(["token", "confirmation", "time-window", "none"] as const).map((m) => (
                  <div className="cat-row" key={m}>
                    <div className="k">{METHOD[m]}</div>
                    <div className="track">
                      <div className="fill" style={{ width: `${(a.byMethod[m] / Math.max(1, a.bookings)) * 100}%` }} />
                    </div>
                    <div className="v">{a.byMethod[m]}</div>
                  </div>
                ))}
              </div>
              <p className="muted-text" style={{ marginTop: 12 }}>
                The token is added by the snippet (or your /book redirect) as <code>al_sid</code> on the engine link. Engines that keep URL
                parameters in their export make attribution exact.
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="block">
        <div className="section-head">
          <div>
            <h2>
              Spoofed bots <span className="zh">伪造的机器人</span>
            </h2>
            <p>The User-Agent names a vendor bot, but the IP is outside that vendor&apos;s published ranges (or the Web Bot Auth signature fails).</p>
          </div>
        </div>
        <div className="card table-wrap">
          <table className="board static">
            <thead>
              <tr>
                <th>Claimed</th>
                <th>IP</th>
                <th className="num">Requests</th>
                <th className="hide-sm">Why it is fake</th>
              </tr>
            </thead>
            <tbody>
              {r.spoofs.map((s) => (
                <tr key={s.claimed + s.ip}>
                  <td style={{ fontWeight: 600 }}>{s.claimed}</td>
                  <td>
                    <code>{s.ip}</code>
                  </td>
                  <td className="num">{s.requests}</td>
                  <td className="hide-sm" style={{ color: "var(--ink-2)", fontSize: 13.5 }}>{s.reason}</td>
                </tr>
              ))}
              {r.spoofs.length === 0 && (
                <tr>
                  <td colSpan={4}>None detected.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="block">
        <div className="section-head">
          <div>
            <h2>
              Agent-browser sessions <span className="zh">AI 代理浏览器会话</span>
            </h2>
            <p>Declared and signed agents are near-certain. Inferred ones are probabilities — every reason is listed.</p>
          </div>
        </div>
        <div className="card table-wrap">
          <table className="board static">
            <thead>
              <tr>
                <th>Started</th>
                <th>Agent</th>
                <th className="num">Probability</th>
                <th className="hide-sm">Path</th>
                <th>Reasons</th>
              </tr>
            </thead>
            <tbody>
              {pickAgents(r.agentBrowsers).map((s) => (
                <tr key={s.sessionId}>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {new Date(s.start).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Singapore" })}
                  </td>
                  <td>
                    {s.label}
                    {s.handoff && <small style={{ display: "block", color: "var(--good-ink)" }}>reached booking engine</small>}
                  </td>
                  <td className="num prob">{Math.round(s.probability * 100)}%</td>
                  <td className="hide-sm" style={{ fontSize: 13, color: "var(--ink-2)", maxWidth: 240 }}>{s.pages.join(" → ")}</td>
                  <td>
                    <ul className="reasons">
                      {s.reasons.map((x, i) => (
                        <li key={i}>{x.detail}</li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted-text" style={{ marginTop: 10 }}>
          Showing a sample of {Math.min(12, r.agentBrowsers.length)} of {r.agentBrowsers.length}, mixing declared, signed and inferred sessions.
        </p>
      </section>

      <section className="block">
        <div className="section-head">
          <div>
            <h2>
              Vendor bots seen <span className="zh">已识别的厂商机器人</span>
            </h2>
          </div>
        </div>
        <div className="card table-wrap">
          <table className="board static">
            <thead>
              <tr>
                <th>Bot</th>
                <th>Class</th>
                <th className="num">Sessions</th>
                <th className="num hide-sm">Requests</th>
                <th>Verification</th>
              </tr>
            </thead>
            <tbody>
              {r.bots.map((b) => (
                <tr key={b.botId}>
                  <td className="venue">
                    <b>{b.name}</b>
                    <small>{b.vendor}</small>
                  </td>
                  <td>
                    <span className="swatch" style={{ background: CLASS[b.class].color }} />
                    {CLASS[b.class].short}
                  </td>
                  <td className="num">{b.sessions}</td>
                  <td className="num hide-sm">{b.requests}</td>
                  <td className="muted-text">
                    {Object.entries(b.verification)
                      .map(([k, v]) => `${v} ${VERIF[k] ?? k}`)
                      .join(" · ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {r.evaluation && (
        <section className="block">
          <div className="section-head">
            <div>
              <h2>
                How well did the classifier do? <span className="zh">分类准确度（合成数据）</span>
              </h2>
              <p>{r.evaluation.note}</p>
            </div>
          </div>
          <div className="card table-wrap">
            <table className="board static">
              <thead>
                <tr>
                  <th>What the session really was</th>
                  <th className="num">Sessions</th>
                  <th className="num">→ agent browser</th>
                  <th className="num">→ human</th>
                  <th className="num hide-sm">of which “possible”</th>
                  <th className="num">→ bot class</th>
                </tr>
              </thead>
              <tbody>
                {r.evaluation.rows.map((x) => (
                  <tr key={x.kind}>
                    <td>{KIND[x.kind] ?? x.kind}</td>
                    <td className="num">{x.total}</td>
                    <td className="num">{x.asAgent}</td>
                    <td className="num">{x.asHuman}</td>
                    <td className="num hide-sm">{x.possible}</td>
                    <td className="num">
                      {x.asBot}
                      {x.spoofFlag ? <small className="muted-text"> ({x.spoofFlag} spoof)</small> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

/** A readable mix: a few of each method, newest first within each. */
function pickAgents<T extends { method: string; start: string }>(xs: T[]): T[] {
  const by = (m: string, n: number) => xs.filter((x) => x.method === m).slice(0, n);
  return [...by("heuristics", 6), ...by("ua-token", 3), ...by("web-bot-auth", 3)].sort((a, b) => b.start.localeCompare(a.start));
}
