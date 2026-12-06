"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Grade, ScoreBar, StatusChip } from "./ui";
import type { Tone } from "@/lib/data";

export interface Row {
  slug: string;
  name: string;
  type: "hotel" | "restaurant";
  host: string;
  score: number;
  grade: string;
  gradeTone: Tone;
  tier: string;
  engine: string;
  engineProven: boolean;
  access: { en: string; tone: Tone };
  cloudflare: string;
  agentTest: boolean;
  /** Journey outcome, if a journey has been run for this venue. */
  journey: { en: string; tone: Tone; replay: boolean } | null;
}

const TABS = [
  { id: "all", en: "All", zh: "全部" },
  { id: "hotel", en: "Hotels", zh: "酒店" },
  { id: "restaurant", en: "Restaurants", zh: "餐厅" },
] as const;

export function Leaderboard({ rows }: { rows: Row[] }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("hotel");
  const router = useRouter();
  const shown = rows.filter((r) => tab === "all" || r.type === tab);

  return (
    <div>
      <div className="section-head">
        <div>
          <h2>
            Singapore leaderboard <span className="zh">新加坡排行榜</span>
          </h2>
          <p>Ranked by AgentLens score — how close an AI agent can get to live availability. Click a venue for every check.</p>
        </div>
        <div className="tabs" role="tablist" aria-label="Venue type">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
              {t.en} <span className="zh">{t.zh}</span>
              <span className="count">{t.id === "all" ? rows.length : rows.filter((r) => r.type === t.id).length}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="card table-wrap">
        <table className="board">
          <thead>
            <tr>
              <th>#</th>
              <th>
                Venue <span className="zh">场所</span>
              </th>
              <th>
                AgentLens score <span className="zh">评分</span>
              </th>
              <th>
                Grade <span className="zh">等级</span>
              </th>
              <th>
                Booking engine <span className="zh">预订引擎</span>
              </th>
              <th title="Agent journey outcome; R = offline replay of the round-2 field test">
                Journey <span className="zh">代理旅程</span>
              </th>
              <th className="hide-sm">
                Bot access <span className="zh">访问</span>
              </th>
              <th className="hide-sm num">
                Cloudflare <span className="zh">CF 分数</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={r.slug} onClick={() => router.push(`/venue/${r.slug}/`)}>
                <td className="rank">{i + 1}</td>
                <td className="venue">
                  <Link href={`/venue/${r.slug}/`} onClick={(e) => e.stopPropagation()}>
                    {r.name}
                  </Link>
                  <small>
                    {r.host}
                    {r.agentTest ? " · agent-tested ✓" : ""}
                  </small>
                </td>
                <td>
                  <ScoreBar score={r.score} label={`${r.name}: ${r.score}/100 — ${r.tier}`} />
                </td>
                <td>
                  <Grade grade={r.grade} tone={r.gradeTone} />
                </td>
                <td>
                  <span className="chip">{r.engine}</span>
                  {r.engineProven && <div className="proven">✓ agents reached availability</div>}
                </td>
                <td className="journey-cell">
                  {r.journey ? (
                    <Link href={`/journeys/${r.slug}/`} onClick={(e) => e.stopPropagation()} title={r.journey.replay ? "Offline replay of the round-2 field test" : "Live run"}>
                      <StatusChip tone={r.journey.tone}>
                        {r.journey.en}
                        {r.journey.replay ? <span className="replay-tag" style={{ marginLeft: 4 }}>R</span> : null}
                      </StatusChip>
                    </Link>
                  ) : (
                    <span className="chip muted">—</span>
                  )}
                </td>
                <td className="hide-sm">
                  <StatusChip tone={r.access.tone}>{r.access.en}</StatusChip>
                </td>
                <td className="hide-sm num">{r.cloudflare}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
