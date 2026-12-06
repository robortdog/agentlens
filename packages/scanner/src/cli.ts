import path from "node:path";
import { writeFile } from "node:fs/promises";
import { scan } from "./scan.js";
import { rebuildIndex, runBatch } from "./batch.js";
import { formatSummary } from "./report.js";
import { SCANNER_VERSION } from "./http.js";

const HELP = `AgentLens ${SCANNER_VERSION} — can AI agents book with you?

Usage
  agentlens scan <url> [--json] [--out file.json]
  agentlens batch <venues.csv> [--out dir] [--only slug1,slug2]
  agentlens index <results-dir> [--rescore]   rebuild index.json (and re-score) from saved results, no network

Options
  --json         print the JSON result only (no human summary)
  --out          write JSON to this file (scan) or directory (batch, default data/results)
  --only         batch: scan only these slugs
  -h, --help     show this help

Politeness: ≤ 8 GET requests per site, 400 ms apart, 12 s timeout, robots.txt respected
for anything beyond the homepage. No forms are ever submitted.`;

function arg(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, target, ...rest] = argv;
  if (!cmd || cmd === "-h" || cmd === "--help" || cmd === "help") {
    console.log(HELP);
    return 0;
  }
  if (cmd === "scan") {
    if (!target) {
      console.error("scan: missing <url>\n\n" + HELP);
      return 2;
    }
    const result = await scan(target);
    const out = arg(rest, "--out");
    if (out) await writeFile(out, JSON.stringify(result, null, 2) + "\n");
    if (rest.includes("--json")) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(formatSummary(result));
      if (!out) console.log("  (add --json for the full JSON result, or --out file.json to save it)\n");
    }
    return 0;
  }
  if (cmd === "batch") {
    if (!target) {
      console.error("batch: missing <venues.csv>\n\n" + HELP);
      return 2;
    }
    const outDir = arg(rest, "--out") ?? path.join(path.dirname(target), "results");
    const only = arg(rest, "--only")?.split(",").map((s) => s.trim()).filter(Boolean);
    const results = await runBatch(target, outDir, { only, log: (s) => console.log(s) });
    console.log(`\nWrote ${results.length} results + index.json to ${outDir}`);
    return 0;
  }
  if (cmd === "index") {
    const dir = target ?? "data/results";
    const { count } = await rebuildIndex(dir, { rescore: rest.includes("--rescore") });
    console.log(`Rebuilt ${dir}/index.json from ${count} results`);
    return 0;
  }
  console.error(`Unknown command "${cmd}"\n\n${HELP}`);
  return 2;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
