import Link from "next/link";
import type { Metadata } from "next";
import { FrictionBadges, OutcomeChip, ReplayTag } from "@/components/Journey";
import { InfoIcon } from "@/components/ui";
import { loadJourney, loadJourneyIndex, seconds, FRICTION } from "@/lib/journeys";
import { loadResults } from "@/lib/data";
import { pageMeta } from "@/lib/site";
import type { FrictionKind } from "@scanner/journey/types";

export const metadata: Metadata = pageMeta({
  title: "Agent journeys",
  description:
    "Step-by-step records of an AI agent going from a Singapore hotel or restaurant homepage toward live availability, with the friction it hit. The journeys shown are replays of a manual field test, not live runs.",
  path: "/journeys/",
});

export default function Journeys() {
  const index = loadJourneyIndex();
  const results = new Map(loadResults().map((r) => [r.venue!.slug, r]));
  const traces = index.map((j) => loadJourney(j.slug)!).filter(Boolean);
  const reached = index.filter((j) => j.outcome === "reached_availability").length;
  const replays = index.filter((j) => j.mode === "replay").length;
  const frictionCount = new Map<FrictionKind, number>();
  for (const j of index) for (const f of j.friction) frictionCount.set(f, (frictionCount.get(f) ?? 0) + 1);
  const withFriction = index.filter((j) => j.friction.length).length;
  const railStops = traces.reduce((n, t) => n + t.safety.length, 0);
  const observed = traces.map((t) => t.observed?.durationSec ?? (t.mode === "live" ? t.durationMs / 1000 : null)).filter((x): x is number => x != null);
  const median = observed.length ? observed.sort((a, b) => a - b)[Math.floor(observed.length / 2)] : null;

  return (
    <div className="wrap">
      <div className="hero" style={{ paddingBottom: 8 }}>
        <div className="eyebrow">Phase 2 · agent journey runner</div>
        <h1>Can an agent get from the homepage to live availability?</h1>
        <div className="zh-line">AI 代理能否从官网一路走到实时空房 / 空位？</div>
        <p className="lede">
          An AI agent drives a real Chromium browser through the venue&apos;s site toward a concrete request — &ldquo;2 adults,
          20–22 Dec&rdquo; or &ldquo;table for 2, Sat 7:30 pm&rdquo; — and AgentLens records every step, the friction it hits, and
          where it stopped. Safety rails in code end every run at the results page, before any guest-details, login or payment form.
        </p>
        <div className="tiles">
          <div className="tile">
            <div className="v">
              <span className="dot tone-good" aria-hidden="true" />
              {reached}/{index.length}
            </div>
            <div className="l">
              Journeys that reached live availability<span className="zh">查到实时可订情况</span>
            </div>
          </div>
          <div className="tile">
            <div className="v">{median != null ? `~${Math.round(median)} s` : "—"}</div>
            <div className="l">
              Median time to availability (observed)<span className="zh">到达可订页的中位时间</span>
            </div>
          </div>
          <div className="tile">
            <div className="v">
              <span className="dot tone-warning" aria-hidden="true" />
              {withFriction}/{index.length}
            </div>
            <div className="l">
              Journeys with friction<span className="zh">遇到摩擦的旅程</span>
            </div>
          </div>
          <div className="tile">
            <div className="v">0</div>
            <div className="l">
              Personal-data fields typed into · forms past search submitted<span className="zh">填写个人信息 · 提交非搜索表单</span>
            </div>
          </div>
        </div>
        {replays > 0 && (
          <div className="callout">
            <InfoIcon />
            <p>
              <strong>
                {replays === index.length ? "All" : replays} journeys shown are offline replays.
              </strong>{" "}
              They were rebuilt from the round-2 manual field test (5 Dec 2026: Perplexity Computer and Gemini Task) and re-run
              through the same runner and safety rails as a live run — the screenshots are labelled wireframe reconstructions, and
              times are the ones observed in the study. Set <code>ANTHROPIC_API_KEY</code> and run <code>npm run journeys</code> to
              replace them with live runs. <Link href="/methodology/#journeys">How it works →</Link>
            </p>
          </div>
        )}
      </div>

      <section className="block">
        <div className="section-head">
          <div>
            <h2>
              Journeys <span className="zh">代理旅程</span>
            </h2>
            <p>One run per venue. Click a venue for the step-by-step timeline with screenshots.</p>
          </div>
        </div>
        <div className="card table-wrap">
          <table className="board">
            <thead>
              <tr>
                <th>Venue</th>
                <th>Outcome</th>
                <th>What it found</th>
                <th className="hide-sm">Friction</th>
                <th className="hide-sm num">Steps</th>
                <th className="hide-sm num">Time</th>
                <th className="hide-sm num">Scan score</th>
              </tr>
            </thead>
            <tbody>
              {traces.map((t) => {
                const slug = t.venue.slug!;
                const scan = results.get(slug);
                return (
                  <tr key={slug}>
                    <td className="venue">
                      <Link href={`/journeys/${slug}/`}>{t.venue.name}</Link>
                      <small>
                        {t.engineHost ?? t.venue.host} {t.mode === "replay" && <ReplayTag />}
                      </small>
                    </td>
                    <td>
                      <OutcomeChip outcome={t.outcome} short />
                    </td>
                    <td style={{ maxWidth: 300 }}>{t.availability?.headline ?? t.outcomeDetail}</td>
                    <td className="hide-sm">
                      <FrictionBadges kinds={Array.from(new Set(t.friction.map((f) => f.kind)))} />
                    </td>
                    <td className="hide-sm num">{t.steps.length}</td>
                    <td className="hide-sm num">{t.observed ? (t.observed.durationSec ? `~${t.observed.durationSec} s` : "n/r") : seconds(t.durationMs)}</td>
                    <td className="hide-sm num">{scan ? `${scan.score.total} (${scan.score.grade})` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {index.length === 0 && <p>No journeys yet. Run <code>npm run journeys:replay</code> or <code>npm run journeys</code>.</p>}
        <p style={{ color: "var(--ink-3)", fontSize: 13, marginTop: 12 }}>
          n/r = time not recorded in the study. Safety-rail interventions across these runs: {railStops}.{" "}
          {frictionCount.size > 0 &&
            `Friction seen: ${Array.from(frictionCount.entries())
              .map(([k, n]) => `${FRICTION[k].en.toLowerCase()} (${n})`)
              .join(", ")}.`}
        </p>
      </section>
    </div>
  );
}
