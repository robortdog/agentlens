import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { Check, CheckCategory } from "@scanner/types";
import { Grade, StatusChip, StatusIcon } from "@/components/ui";
import { ACCESS_LABEL, GRADE_TONE, engineLabel, loadResult, loadResults } from "@/lib/data";
import { loadJourney } from "@/lib/journeys";
import { pageMeta } from "@/lib/site";
import { FrictionBadges, OutcomeChip, ReplayTag } from "@/components/Journey";

export const dynamicParams = false;

export function generateStaticParams() {
  return loadResults().map((r) => ({ slug: r.venue!.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const r = loadResult(slug);
  if (!r?.venue) return { title: "Venue" };
  const scanned = new Date(r.scannedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Singapore" });
  return pageMeta({
    title: `${r.venue.name} — agent-readiness score`,
    description: `${r.venue.name} scored ${r.score.total}/100 (grade ${r.score.grade}) in the AgentLens read-only scan of ${r.host} on ${scanned}. Booking engine: ${engineLabel(r)}. The score is a website scan, not a booking attempt.`,
    path: `/venue/${slug}/`,
  });
}

const CATS: { id: CheckCategory; en: string; zh: string; blurb: string }[] = [
  { id: "access", en: "Access", zh: "访问", blurb: "Can an agent load the site?" },
  { id: "booking", en: "Booking", zh: "预订", blurb: "Is there an engine agents can operate?" },
  { id: "facts", en: "Facts", zh: "信息", blurb: "Can an agent read hours, address, reservations?" },
  { id: "discovery", en: "Discovery", zh: "发现", blurb: "llms.txt, Markdown, sitemap" },
];

function CheckRow({ c }: { c: Check }) {
  return (
    <li>
      <StatusIcon status={c.status} />
      <div>
        <div className="label">
          {c.label}
          <span className="zh">{c.labelZh}</span>
        </div>
        <div className="detail">{c.detail}</div>
      </div>
      <div className="pts">{c.max ? `${c.points} / ${c.max}` : "—"}</div>
    </li>
  );
}

export default async function VenuePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = loadResult(slug);
  if (!r || !r.venue) notFound();
  const s = r.score;
  const access = ACCESS_LABEL[r.access.verdict];
  const research = r.venue.research;
  const userAgents = r.robots.agents.filter((a) => a.category === "user-agent");
  const blockedTraining = r.robots.agents.filter((a) => a.category === "training" && a.blockedSite);
  const journey = loadJourney(slug);

  return (
    <div className="wrap">
      <div className="crumbs">
        <Link href="/">Leaderboard</Link> / {r.venue.type === "hotel" ? "Hotels" : "Restaurants"} / {r.venue.name}
      </div>

      <div className="venue-head">
        <div>
          <h1>{r.venue.name}</h1>
          <div className="meta">
            <span className="chip">{r.venue.type === "hotel" ? "Hotel 酒店" : "Restaurant 餐厅"}</span>
            <a href={r.finalUrl} rel="nofollow noopener" target="_blank">
              {r.host}
            </a>
            <span className="zh">· scanned {new Date(r.scannedAt).toLocaleString("en-SG", { dateStyle: "medium", timeStyle: "short" })} · {r.requests} requests</span>
          </div>
        </div>
        <div className="big-score">
          <div className="n">
            {s.total}
            <small>/100</small>
          </div>
          <div>
            <Grade grade={s.grade} tone={GRADE_TONE[s.grade]} />
            <div className="t">
              {s.tier} <span className="zh">{s.tierZh}</span>
            </div>
          </div>
        </div>
      </div>

      <section className="block grid-3">
        <div className="card card-pad">
          <h3 style={{ fontSize: 15, marginBottom: 14 }}>
            Score breakdown <span className="zh">分项得分</span>
          </h3>
          <div className="cat-bars">
            {CATS.map((c) => {
              const v = s.byCategory[c.id];
              return (
                <div className="cat-row" key={c.id} title={`${c.en}: ${v.points}/${v.max} — ${c.blurb}`}>
                  <div className="k">
                    {c.en} <small>{c.zh}</small>
                  </div>
                  <div className="track" role="img" aria-label={`${v.points} of ${v.max}`}>
                    <div className="fill" style={{ width: `${(v.points / v.max) * 100}%` }} />
                  </div>
                  <div className="v">
                    {v.points}/{v.max}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card card-pad">
          <h3 style={{ fontSize: 15, marginBottom: 12 }}>
            Booking engine <span className="zh">预订引擎</span>
          </h3>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{engineLabel(r)}</div>
          {r.booking.primary && (
            <ul className="evidence">
              {r.booking.primary.evidence.slice(0, 3).map((e) => (
                <li key={e.value}>
                  <span className="where">{e.where}</span> {e.value}
                </li>
              ))}
            </ul>
          )}
          {r.booking.engines.length > 1 && (
            <p style={{ fontSize: 13, color: "var(--ink-2)", margin: "10px 0 0" }}>
              Also seen: {r.booking.engines.filter((e) => e.id !== r.booking.primary?.id).map((e) => e.name).join(", ")}
            </p>
          )}
          {r.booking.reservationPage.url && (
            <p style={{ fontSize: 13, color: "var(--ink-2)", margin: "10px 0 0" }}>
              Reservation page: {r.booking.reservationPage.fetched ? "scanned" : `not fetched (${r.booking.reservationPage.skippedReason ?? `HTTP ${r.booking.reservationPage.status}`})`}
            </p>
          )}
        </div>

        <div className="card card-pad">
          <h3 style={{ fontSize: 15, marginBottom: 12 }}>
            Agent access <span className="zh">代理访问</span>
          </h3>
          <StatusChip tone={access.tone}>
            {access.en} · {access.zh}
          </StatusChip>
          <dl className="kv" style={{ marginTop: 12, gridTemplateColumns: "110px 1fr" }}>
            <dt>Browser UA</dt>
            <dd>{r.access.browser.status ? `HTTP ${r.access.browser.status}` : r.access.browser.error}{r.access.browser.markers.length ? ` · ${r.access.browser.markers[0]}` : ""}</dd>
            <dt>AI-agent UA</dt>
            <dd>{r.access.agent.status ? `HTTP ${r.access.agent.status}` : r.access.agent.error}{r.access.agent.markers.length ? ` · ${r.access.agent.markers[0]}` : ""}</dd>
            <dt>CDN</dt>
            <dd>{r.access.cdn ?? "—"}</dd>
            <dt>User agents</dt>
            <dd>{userAgents.some((a) => a.blockedSite) ? `Blocked: ${userAgents.filter((a) => a.blockedSite).map((a) => a.token).join(", ")}` : "ChatGPT-User, Perplexity-User, Claude-User allowed"}</dd>
            <dt>Training opt-out</dt>
            <dd>{blockedTraining.length ? blockedTraining.map((a) => a.token).join(", ") : "none"}</dd>
          </dl>
        </div>
      </section>

      {(research?.agentTest || research?.cloudflareLevel) && (
        <section className="block" style={{ paddingTop: 0 }}>
          <div className="callout">
            <span className="eyebrow" style={{ whiteSpace: "nowrap", marginTop: 2 }}>Field test</span>
            <p>
              {research.agentTest ? (
                <>
                  <strong>Agent mode reached live availability:</strong> {research.agentTest}.{" "}
                </>
              ) : null}
              Cloudflare readiness: {research.cloudflareScore != null ? `${research.cloudflareScore}/100` : "—"} ({research.cloudflareLevel ?? "n/a"}).
              {research.notes ? ` ${research.notes}.` : ""} <Link href="/research/">Research →</Link>
            </p>
          </div>
        </section>
      )}

      {journey && (
        <section className="block" style={{ paddingTop: 0 }}>
          <div className="card card-pad journey-card">
            <div>
              <h3 style={{ fontSize: 15, marginBottom: 10 }}>
                Agent journey <span className="zh">代理旅程</span> {journey.mode === "replay" && <ReplayTag />}
              </h3>
              <OutcomeChip outcome={journey.outcome} />
              <p style={{ margin: "10px 0 0", fontSize: 14 }}>
                {journey.availability?.headline ?? journey.outcomeDetail} · {journey.steps.length} steps · {journey.domains.join(" → ")}
              </p>
            </div>
            <div>
              <FrictionBadges kinds={Array.from(new Set(journey.friction.map((f) => f.kind)))} empty="No friction observed" />
              <p style={{ margin: "10px 0 0" }}>
                <Link href={`/journeys/${slug}/`}>Step-by-step timeline →</Link>
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="block grid-2" style={{ alignItems: "start", paddingTop: 0 }}>
        <div className="card">
          <div className="card-pad" style={{ paddingBottom: 4 }}>
            <h3 style={{ fontSize: 15 }}>
              Every check <span className="zh">全部检查项</span>
            </h3>
          </div>
          {CATS.map((cat) => (
            <div key={cat.id}>
              <div className="cat-title">
                {cat.en} · {cat.zh}
              </div>
              <ul className="checks">
                {s.checks.filter((c) => c.category === cat.id).map((c) => (
                  <CheckRow key={c.id} c={c} />
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="card card-pad">
          <h3 style={{ fontSize: 15, marginBottom: 14 }}>
            Fix list <span className="zh">改进清单</span>
          </h3>
          {s.fixes.length ? (
            <ol className="fixes">
              {s.fixes.map((f) => (
                <li key={f.checkId}>
                  <span>{f.text}</span>
                  <span className="gain">+{f.priority} pts</span>
                </li>
              ))}
            </ol>
          ) : (
            <p style={{ color: "var(--ink-2)", margin: 0 }}>Nothing to fix — every scored check passes.</p>
          )}
          {r.errors.length > 0 && (
            <p style={{ fontSize: 12.5, color: "var(--ink-3)", marginTop: 16 }}>Scanner notes: {r.errors.join("; ")}</p>
          )}
        </div>
      </section>
    </div>
  );
}
