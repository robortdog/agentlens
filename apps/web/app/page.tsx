import { Leaderboard, type Row } from "@/components/Leaderboard";
import { InfoIcon } from "@/components/ui";
import { ACCESS_LABEL, GRADE_TONE, engineLabel, loadResults, scannedOn } from "@/lib/data";
import { HEADLINE } from "@/lib/research";
import { OUTCOME, journeyMap } from "@/lib/journeys";
import Link from "next/link";

const PROVEN = new Set(["synxis", "sevenrooms", "tablecheck"]);

export default function Home() {
  const results = loadResults();
  const journeys = journeyMap();
  const rows: Row[] = results.map((r) => ({
    slug: r.venue!.slug,
    name: r.venue!.name,
    type: r.venue!.type,
    host: r.host,
    score: r.score.total,
    grade: r.score.grade,
    gradeTone: GRADE_TONE[r.score.grade],
    tier: r.score.tier,
    engine: engineLabel(r),
    engineProven: PROVEN.has(r.booking.primary?.id ?? ""),
    access: ACCESS_LABEL[r.access.verdict],
    cloudflare: r.venue!.research?.cloudflareScore != null ? String(r.venue!.research.cloudflareScore) : "failed",
    agentTest: Boolean(r.venue!.research?.agentTest),
    journey: (() => {
      const j = journeys.get(r.venue!.slug);
      return j ? { en: OUTCOME[j.outcome].short, tone: OUTCOME[j.outcome].tone, replay: j.mode === "replay" } : null;
    })(),
  }));
  const withEngine = results.filter((r) => r.booking.primary).length;
  const walled = results.filter((r) => r.access.verdict === "all-blocked" || r.access.verdict === "unreachable").length;

  return (
    <>
      <div className="wrap hero">
        <div className="eyebrow">Singapore · hotels & restaurants · scanned {scannedOn(results)}</div>
        <h1>Can AI agents actually book with you — and would you even know if they did?</h1>
        <div className="zh-line">AI 代理真的能在你这里完成预订吗？如果它们做到了，你会知道吗？</div>
        <p className="lede">
          AgentLens scans a venue&apos;s website the way an AI agent experiences it: robots rules for AI agents, bot walls, the
          booking engine behind the &ldquo;Book now&rdquo; button, and the structured facts an agent needs. Scores are weighted
          toward one question — <strong>can an agent get to live availability?</strong>
        </p>
        <div className="tiles">
          {HEADLINE.map((h) => (
            <div className="tile" key={h.value + h.label}>
              <div className="v">
                <span className={`dot tone-${h.tone}`} aria-hidden="true" />
                {h.value}
              </div>
              <div className="l">
                {h.label}
                <span className="zh">{h.zh}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="callout">
          <InfoIcon />
          <p>
            <strong>Readiness files ≠ bookability.</strong> In our field test, agent modes reached live availability on 5 of 5
            venues — including an L1 site and one that blocks scanners — by operating the human booking UI. The real chokepoints
            are booking engines. AgentLens found an online engine for {withEngine} of {results.length} venues; {walled} could not be scanned
            by scripts at all (bot walls or DNS). <Link href="/research/">Read the research →</Link>
          </p>
        </div>
      </div>
      <section className="block">
        <div className="wrap">
          <Leaderboard rows={rows} />
        </div>
      </section>
    </>
  );
}
