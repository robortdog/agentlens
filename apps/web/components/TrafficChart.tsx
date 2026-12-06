"use client";

import { useState } from "react";
import type { TrafficClass } from "@traffic/types";

export interface DayRow {
  date: string;
  values: Partial<Record<TrafficClass, number>>;
}

/** Stacked daily bars (AI classes only), 2px surface gaps, rounded top, hover tooltip per day. */
export function TrafficChart({ rows, series }: { rows: DayRow[]; series: { key: TrafficClass; label: string; color: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 220;
  const padL = 30;
  const padB = 22;
  const totals = rows.map((r) => series.reduce((n, s) => n + (r.values[s.key] ?? 0), 0));
  const rawMax = Math.max(1, ...totals);
  const step = rawMax > 40 ? 10 : rawMax > 20 ? 5 : rawMax > 8 ? 2 : 1;
  const max = Math.ceil(rawMax / step) * step;
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step).filter((t, i, a) => a.length <= 6 || i % 2 === 0);
  const plotH = H - padB - 6;
  const slot = (W - padL) / rows.length;
  const bw = Math.min(28, slot * 0.62);
  const y = (v: number) => 6 + plotH - (v / max) * plotH;
  const h = hover != null ? rows[hover] : null;

  return (
    <div className="daychart" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="AI sessions per day by class">
        {ticks.map((t) => (
          <g key={t}>
            <line className="gridline" x1={padL} x2={W} y1={y(t)} y2={y(t)} />
            <text className="axis" x={padL - 6} y={y(t) + 4} textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        {rows.map((r, i) => {
          const cx = padL + slot * i + slot / 2;
          let acc = 0;
          const segs = series.filter((s) => (r.values[s.key] ?? 0) > 0);
          return (
            <g key={r.date}>
              <rect className={`hit${hover === i ? " on" : ""}`} x={padL + slot * i} y={0} width={slot} height={H - padB} onMouseEnter={() => setHover(i)} />
              {segs.map((s, j) => {
                const v = r.values[s.key] ?? 0;
                const top = y(acc + v);
                const bottom = y(acc);
                acc += v;
                const gap = j < segs.length - 1 ? 2 : 0; // 2px surface gap between stacked segments
                const hgt = Math.max(0, bottom - top - (j > 0 ? 2 : 0));
                const isTop = j === segs.length - 1;
                return isTop ? (
                  <path key={s.key} d={roundTop(cx - bw / 2, top, bw, hgt, Math.min(4, hgt))} fill={s.color} pointerEvents="none" />
                ) : (
                  <rect key={s.key} x={cx - bw / 2} y={top + gap * 0} width={bw} height={hgt} fill={s.color} pointerEvents="none" />
                );
              })}
              {(rows.length <= 16 ? true : i % 2 === 0) && (
                <text className="axis" x={cx} y={H - 6} textAnchor="middle">
                  {dayLabel(r.date)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {h && hover != null && (
        <div className="tip" style={{ left: `min(calc(${((padL + slot * hover + slot) / W) * 100}% + 8px), calc(100% - 190px))`, top: 8 }}>
          <b>{dayLabel(h.date, true)}</b>
          {series.map((s) => (
            <div className="row" key={s.key}>
              <span>
                <span className="swatch" style={{ background: s.color }} />
                {s.label}
              </span>
              <span>{h.values[s.key] ?? 0}</span>
            </div>
          ))}
          <div className="row" style={{ borderTop: "1px solid var(--hairline)", marginTop: 4, paddingTop: 4 }}>
            <span>AI sessions</span>
            <span>{totals[hover]}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function roundTop(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0) return "";
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

function dayLabel(iso: string, long = false): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", long ? { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" });
}
