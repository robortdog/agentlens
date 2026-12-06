import type { FrictionKind, JourneyOutcome } from "@scanner/journey/types";
import { StatusChip } from "./ui";
import { FRICTION, OUTCOME } from "@/lib/journeys";

export function OutcomeChip({ outcome, short = false }: { outcome: JourneyOutcome; short?: boolean }) {
  const o = OUTCOME[outcome];
  return (
    <StatusChip tone={o.tone} title={o.zh}>
      {o.en}
      {!short && <span className="zh"> {o.zh}</span>}
    </StatusChip>
  );
}

export function FrictionBadges({ kinds, empty = "None" }: { kinds: FrictionKind[]; empty?: string }) {
  if (!kinds.length) return <span className="muted-text">{empty}</span>;
  return (
    <span className="badges">
      {kinds.map((k) => (
        <span className="badge" key={k} title={FRICTION[k].zh}>
          {FRICTION[k].en}
        </span>
      ))}
    </span>
  );
}

export function ReplayTag() {
  return (
    <span className="replay-tag" title="Rebuilt from the round-2 manual research and re-run offline through the real runner and safety rails">
      Replay
    </span>
  );
}
