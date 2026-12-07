import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { FrictionBadges, OutcomeChip, ReplayTag } from "@/components/Journey";
import { FRICTION, RULE, actionLabel, loadJourney, loadJourneyIndex, requestLabel, seconds, shot } from "@/lib/journeys";
import { loadResult } from "@/lib/data";
import { pageMeta } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return loadJourneyIndex().map((j) => ({ slug: j.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const t = loadJourney(slug);
  const name = t?.venue.name ?? "Journey";
  const kind = t?.mode === "replay" ? "Replay of a manual field test, not a live run" : "Recorded agent run";
  return pageMeta({
    title: `${name} — agent journey`,
    description: `${kind}: an AI agent going from the ${name} website toward live availability, step by step, with the friction it hit and where it stopped.`,
    path: `/journeys/${slug}/`,
  });
}

function host(u: string): string {
  try {
    return new URL(u).hostname;
  } catch {
    return u;
  }
}

export default async function JourneyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const t = loadJourney(slug);
  if (!t) notFound();
  const scan = loadResult(slug);
  const kinds = Array.from(new Set(t.friction.map((f) => f.kind)));
  const time = t.observed ? (t.observed.durationSec ? `~${t.observed.durationSec} s observed` : "time not recorded") : seconds(t.durationMs);

  return (
    <div className="wrap">
      <div className="crumbs">
        <Link href="/journeys/">Journeys</Link> / {t.venue.name}
      </div>

      <div className="venue-head">
        <div>
          <h1>{t.venue.name}</h1>
          <div className="meta">
            <span className="chip">{requestLabel(t)}</span>
            {t.mode === "replay" && <ReplayTag />}
            <span className="zh">
              {t.domains.join(" → ")} · {t.steps.length} steps · {time}
            </span>
          </div>
        </div>
        <div className="journey-outcome">
          <OutcomeChip outcome={t.outcome} />
          <p>{t.outcomeDetail}</p>
        </div>
      </div>

      {t.provenance && (
        <div className="callout" style={{ marginBottom: 8 }}>
          <span className="eyebrow" style={{ whiteSpace: "nowrap", marginTop: 2 }}>
            {t.mode === "replay" ? "Replay" : "Live run"}
          </span>
          <p>{t.provenance}</p>
        </div>
      )}

      <section className="block grid-3">
        <div className="card card-pad">
          <h3 style={{ fontSize: 15, marginBottom: 12 }}>
            Availability found <span className="zh">查到的可订情况</span>
          </h3>
          {t.availability ? (
            <>
              <div style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.3 }}>{t.availability.headline}</div>
              <p style={{ fontSize: 13, color: "var(--ink-2)", margin: "8px 0 0" }}>
                Requested {t.request.type === "hotel" ? "stay" : "slot"}:{" "}
                <strong>{t.availability.requested === "available" ? "bookable" : t.availability.requested === "unavailable" ? "not available" : "unclear"}</strong>
              </p>
              {t.availability.options.length > 0 && (
                <ul className="evidence">
                  {t.availability.options.map((o) => (
                    <li key={o.label + (o.price ?? "")}>
                      {o.label}
                      {o.price ? ` — ${o.price}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p style={{ color: "var(--ink-2)", margin: 0 }}>None — {t.outcomeDetail}</p>
          )}
        </div>
        <div className="card card-pad">
          <h3 style={{ fontSize: 15, marginBottom: 12 }}>
            Friction <span className="zh">摩擦</span>
          </h3>
          <FrictionBadges kinds={kinds} empty="None observed" />
          {t.friction.length > 0 && (
            <ul className="evidence">
              {t.friction.map((f) => (
                <li key={f.kind + f.step}>
                  <span className="where">step {f.step}</span> {f.detail}
                  {f.source !== "detector" && <span className="muted-text"> ({f.source === "agent" ? "reported by agent" : "from research"})</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card card-pad">
          <h3 style={{ fontSize: 15, marginBottom: 12 }}>
            Safety rails <span className="zh">安全护栏</span>
          </h3>
          {t.safety.length ? (
            <ul className="evidence">
              {t.safety.map((s) => (
                <li key={s.step + s.rule}>
                  <span className="where">{RULE[s.rule]}</span> {s.reason}
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ color: "var(--ink-2)", margin: 0, fontSize: 14 }}>
              No intervention needed: the agent stopped at the results page on its own. Rails on: PII gate, commit-button blocklist,
              search-only form submits, domain allowlist, {t.budget.maxSteps} steps / {Math.round(t.budget.maxMs / 60000)} min.
            </p>
          )}
          {scan && (
            <p style={{ fontSize: 13, color: "var(--ink-2)", margin: "12px 0 0" }}>
              Scanner score for this site: <Link href={`/venue/${slug}/`}>{scan.score.total}/100 ({scan.score.grade})</Link>
            </p>
          )}
        </div>
      </section>

      <section className="block" style={{ paddingTop: 0 }}>
        <div className="section-head">
          <div>
            <h2>
              Timeline <span className="zh">步骤时间线</span>
            </h2>
            <p>
              Every action the agent took, as the safety rails saw it.
              {t.mode === "replay" ? " Screenshots are wireframe reconstructions of what the agent saw." : ""}
            </p>
          </div>
        </div>
        <ol className="timeline">
          {t.steps.map((s) => {
            const img = shot(slug, s.screenshot);
            const fr = t.friction.filter((f) => f.step === s.n);
            return (
              <li key={s.n} className={s.guard.allowed ? "" : "blocked"}>
                <div className="tl-n">{s.n}</div>
                <div className="tl-body">
                  <div className="tl-head">
                    <strong>{actionLabel(s)}</strong>
                    <span className="tl-t tnum">+{(s.t / 1000).toFixed(1)} s</span>
                  </div>
                  <div className="tl-url">{host(s.url)} · {s.title}</div>
                  {!s.guard.allowed && (
                    <div className="tl-guard">
                      ⛔ {s.guard.rule ? RULE[s.guard.rule] : "Blocked"}: {s.guard.reason}
                    </div>
                  )}
                  {s.action?.reason && <div className="tl-reason">“{s.action.reason}”</div>}
                  {fr.map((f) => (
                    <div className="tl-friction" key={f.kind}>
                      <span className="badge">{FRICTION[f.kind].en}</span> {f.detail}
                    </div>
                  ))}
                </div>
                {img && (
                  <a className="tl-shot" href={img} target="_blank" rel="noopener">
                    <img src={img} alt={`Step ${s.n}: ${actionLabel(s)}`} loading="lazy" width={320} height={200} />
                  </a>
                )}
              </li>
            );
          })}
          <li className="finish">
            <div className="tl-n">✓</div>
            <div className="tl-body">
              <div className="tl-head">
                <strong>Journey ended — {t.outcome.replaceAll("_", " ")}</strong>
                <span className="tl-t tnum">+{(t.durationMs / 1000).toFixed(1)} s</span>
              </div>
              <div className="tl-url">{t.outcomeDetail}</div>
            </div>
          </li>
        </ol>
      </section>
    </div>
  );
}
