import fs from "node:fs";
import path from "node:path";
import type { ScanResult } from "@scanner/types";

/** Scan results are produced by `npm run batch` and read at build time (static export). */
const RESULTS_DIR = path.join(process.cwd(), "..", "..", "data", "results");

export interface IndexFile {
  generatedAt: string;
  count: number;
}

export function loadResults(): ScanResult[] {
  if (!fs.existsSync(RESULTS_DIR)) return [];
  return fs
    .readdirSync(RESULTS_DIR)
    .filter((f) => f.endsWith(".json") && f !== "index.json")
    .map((f) => JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, f), "utf8")) as ScanResult)
    .filter((r) => r.venue)
    .sort((a, b) => b.score.total - a.score.total || a.venue!.name.localeCompare(b.venue!.name));
}

export function loadResult(slug: string): ScanResult | null {
  const file = path.join(RESULTS_DIR, `${slug}.json`);
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as ScanResult) : null;
}

export function scannedOn(results: ScanResult[]): string {
  const latest = results.map((r) => r.scannedAt).sort().at(-1);
  return latest ? new Date(latest).toLocaleDateString("en-SG", { day: "numeric", month: "short", year: "numeric" }) : "—";
}

export const ACCESS_LABEL: Record<ScanResult["access"]["verdict"], { en: string; zh: string; tone: Tone }> = {
  open: { en: "Open", zh: "开放", tone: "good" },
  "agent-challenged": { en: "Agents challenged", zh: "代理被质询", tone: "warning" },
  "agent-blocked": { en: "Agents blocked", zh: "代理被拦截", tone: "critical" },
  "all-blocked": { en: "Bots walled off", zh: "自动化全拦截", tone: "serious" },
  unreachable: { en: "Unreachable", zh: "无法访问", tone: "critical" },
};

export type Tone = "good" | "warning" | "serious" | "critical" | "neutral";

export const GRADE_TONE: Record<string, Tone> = { A: "good", B: "good", C: "warning", D: "serious", E: "critical" };

export function engineLabel(r: ScanResult): string {
  if (r.booking.primary) return r.booking.primary.name;
  if (r.booking.kind === "contact-only") return "Phone / email only";
  return r.access.verdict === "open" ? "None found" : "Not visible to scanner";
}
