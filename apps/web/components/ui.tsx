import type { CheckStatus } from "@scanner/types";
import type { Tone } from "@/lib/data";

export function Grade({ grade, tone }: { grade: string; tone: Tone }) {
  return (
    <span className={`grade tone-${tone}`} aria-label={`Grade ${grade}`}>
      {grade}
    </span>
  );
}

export function StatusChip({ tone, children, title }: { tone: Tone; children: React.ReactNode; title?: string }) {
  return (
    <span className={`chip tone-${tone}`} title={title}>
      <span className="dot" aria-hidden="true" />
      {children}
    </span>
  );
}

export function ScoreBar({ score, label }: { score: number; label?: string }) {
  return (
    <div className="scorebar" title={label ?? `AgentLens score ${score}/100`}>
      <b>{score}</b>
      <div className="track" role="img" aria-label={`${score} out of 100`}>
        <div className="fill" style={{ width: `${Math.max(score, 1)}%` }} />
      </div>
    </div>
  );
}

const STATUS_GLYPH: Record<CheckStatus, string> = { pass: "✓", warn: "!", fail: "✕", info: "i" };
const STATUS_WORD: Record<CheckStatus, string> = { pass: "Pass", warn: "Partial", fail: "Fail", info: "Info" };

export function StatusIcon({ status }: { status: CheckStatus }) {
  return (
    <span className={`status-icon ${status}`} title={STATUS_WORD[status]}>
      <span aria-hidden="true">{STATUS_GLYPH[status]}</span>
      <span className="sr-only">{STATUS_WORD[status]}</span>
    </span>
  );
}

export function InfoIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 7.5v.5" strokeLinecap="round" />
    </svg>
  );
}
