import type { CheckStatus, ScanResult } from "./types.js";

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code: string, s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = (s: string) => c("1", s);
const dim = (s: string) => c("2", s);
const ICON: Record<CheckStatus, string> = {
  pass: c("32", "✔"),
  warn: c("33", "▲"),
  fail: c("31", "✖"),
  info: c("36", "ℹ"),
};

const VERDICT: Record<ScanResult["access"]["verdict"], string> = {
  open: "open to AI agents",
  "agent-blocked": "blocks declared AI agents",
  "agent-challenged": "challenges declared AI agents",
  "all-blocked": "blocks all automated requests",
  unreachable: "unreachable",
};

/** Human-readable summary for the terminal. */
export function formatSummary(r: ScanResult): string {
  const lines: string[] = [];
  const s = r.score;
  const title = r.venue ? `${r.venue.name} (${r.venue.type})` : r.host;
  lines.push("");
  lines.push(`${bold("AgentLens")} ${dim("·")} ${bold(title)}`);
  lines.push(dim(`${r.finalUrl}  ·  ${r.requests} requests  ·  ${r.scannedAt}`));
  lines.push("");
  lines.push(`  Score  ${bold(`${s.total}/100`)}  grade ${bold(s.grade)} — ${s.tier}`);
  lines.push(
    `  ${dim(
      `access ${s.byCategory.access.points}/${s.byCategory.access.max} · booking ${s.byCategory.booking.points}/${s.byCategory.booking.max} · facts ${s.byCategory.facts.points}/${s.byCategory.facts.max} · discovery ${s.byCategory.discovery.points}/${s.byCategory.discovery.max}`,
    )}`,
  );
  lines.push("");
  lines.push(`  Booking engine  ${bold(r.booking.primary?.name ?? (r.booking.kind === "contact-only" ? "phone/email only" : "none found"))}`);
  if (r.booking.engines.length > 1) {
    lines.push(`  ${dim(`also seen: ${r.booking.engines.filter((e) => e !== r.booking.primary).map((e) => e.name).join(", ")}`)}`);
  }
  lines.push(`  Bot access      ${VERDICT[r.access.verdict]}${r.access.cdn ? dim(` (${r.access.cdn})`) : ""}`);
  lines.push("");
  for (const check of s.checks) {
    const pts = check.max ? dim(` ${check.points}/${check.max}`) : "";
    lines.push(`  ${ICON[check.status]} ${check.label}${pts}`);
    lines.push(`    ${dim(check.detail)}`);
  }
  if (s.fixes.length) {
    lines.push("");
    lines.push(bold("  Top fixes"));
    s.fixes.slice(0, 5).forEach((f, i) => lines.push(`  ${i + 1}. ${f.text} ${dim(`(+${f.priority})`)}`));
  }
  if (r.errors.length) {
    lines.push("");
    lines.push(dim(`  Notes: ${r.errors.join("; ")}`));
  }
  lines.push("");
  return lines.join("\n");
}
