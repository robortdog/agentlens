import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { scan } from "./scan.js";
import type { ScanOptions } from "./scan.js";
import { scoreScan } from "./score.js";
import type { ScanResult, VenueType } from "./types.js";

export interface VenueRow {
  slug: string;
  name: string;
  type: VenueType;
  url: string;
  cloudflareScore: number | null;
  cloudflareLevel: string | null;
  agentTest: string | null;
  notes: string | null;
}

/** Tiny RFC 4180-ish CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  const [header, ...body] = rows;
  if (!header) return [];
  const keys = header.map((h) => h.trim().replace(/^\uFEFF/, ""));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

export function toVenues(rows: Record<string, string>[]): VenueRow[] {
  return rows.map((r) => {
    if (r.type !== "hotel" && r.type !== "restaurant") throw new Error(`Unknown venue type "${r.type}" for ${r.name}`);
    return {
      slug: r.slug,
      name: r.name,
      type: r.type,
      url: r.url,
      cloudflareScore: r.cloudflare_score ? Number(r.cloudflare_score) : null,
      cloudflareLevel: r.cloudflare_level || null,
      agentTest: r.agent_test || null,
      notes: r.notes || null,
    };
  });
}

export interface LeaderboardEntry {
  slug: string;
  name: string;
  type: VenueType;
  host: string;
  score: number;
  grade: string;
  tier: string;
  engine: string | null;
  engineKind: string;
  access: string;
  cloudflareScore: number | null;
  agentTest: string | null;
}

export function toLeaderboard(results: ScanResult[]): LeaderboardEntry[] {
  return results
    .filter((r) => r.venue)
    .map((r) => ({
      slug: r.venue!.slug,
      name: r.venue!.name,
      type: r.venue!.type,
      host: r.host,
      score: r.score.total,
      grade: r.score.grade,
      tier: r.score.tier,
      engine: r.booking.primary?.name ?? null,
      engineKind: r.booking.kind,
      access: r.access.verdict,
      cloudflareScore: r.venue!.research?.cloudflareScore ?? null,
      agentTest: r.venue!.research?.agentTest ?? null,
    }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export async function runBatch(
  csvPath: string,
  outDir: string,
  opts: Omit<ScanOptions, "venue"> & { only?: string[]; log?: (s: string) => void } = {},
): Promise<ScanResult[]> {
  const log = opts.log ?? (() => undefined);
  const venues = toVenues(parseCsv(await readFile(csvPath, "utf8"))).filter(
    (v) => !opts.only?.length || opts.only.includes(v.slug),
  );
  await mkdir(outDir, { recursive: true });
  const results: ScanResult[] = [];
  for (const [i, v] of venues.entries()) {
    log(`[${i + 1}/${venues.length}] ${v.name} — ${v.url}`);
    const result = await scan(v.url, {
      ...opts,
      venue: {
        name: v.name,
        type: v.type,
        slug: v.slug,
        research: { cloudflareScore: v.cloudflareScore, cloudflareLevel: v.cloudflareLevel, agentTest: v.agentTest, notes: v.notes },
      },
    });
    log(`      → ${result.score.total}/100 (${result.score.grade}) · ${result.booking.primary?.name ?? result.booking.kind} · ${result.access.verdict}`);
    await writeFile(path.join(outDir, `${v.slug}.json`), JSON.stringify(result, null, 2) + "\n");
    results.push(result);
  }
  await rebuildIndex(outDir);
  return results;
}

/** Rebuilds index.json from every result file in a directory (so partial re-runs keep the full board). */
export async function rebuildIndex(outDir: string, opts: { rescore?: boolean } = {}): Promise<{ count: number }> {
  const all: ScanResult[] = [];
  for (const f of (await readdir(outDir)).filter((f) => f.endsWith(".json") && f !== "index.json").sort()) {
    const file = path.join(outDir, f);
    const r = JSON.parse(await readFile(file, "utf8")) as ScanResult;
    if (opts.rescore) {
      // Re-apply the current scoring model to the saved observations (no network).
      r.score = scoreScan({ robots: r.robots, discovery: r.discovery, schema: r.schema, booking: r.booking, access: r.access });
      await writeFile(file, JSON.stringify(r, null, 2) + "\n");
    }
    all.push(r);
  }
  const scannedAt = all.map((r) => r.scannedAt).sort();
  const index = {
    generatedAt: scannedAt[scannedAt.length - 1] ?? new Date().toISOString(),
    count: all.length,
    leaderboard: toLeaderboard(all),
  };
  await writeFile(path.join(outDir, "index.json"), JSON.stringify(index, null, 2) + "\n");
  return { count: all.length };
}
