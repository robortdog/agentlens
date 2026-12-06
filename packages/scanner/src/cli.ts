import path from "node:path";
import { writeFile } from "node:fs/promises";
import { scan } from "./scan.js";
import { rebuildIndex, runBatch } from "./batch.js";
import { formatSummary } from "./report.js";
import { SCANNER_VERSION } from "./http.js";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { VenueType } from "./types.js";

const HELP = `AgentLens ${SCANNER_VERSION} — can AI agents book with you?

Usage
  agentlens scan <url> [--json] [--out file.json]
  agentlens batch <venues.csv> [--out dir] [--only slug1,slug2]
  agentlens index <results-dir> [--rescore]   rebuild index.json (and re-score) from saved results, no network

  agentlens journey <url> --type hotel|restaurant [--date 2026-12-20..2026-12-22] [--time 19:30] [--party 2]
                          [--model claude-sonnet-5-5] [--out dir] [--max-steps 40] [--max-seconds 240]
                          [--allow extra-domain.com,…] [--headed]
                                  live agent journey (Playwright + Claude; needs ANTHROPIC_API_KEY)
  agentlens journey --replay <slug|scenario.json> [--out dir] [--screenshots]
                                  offline replay: simulated site + scripted agent through the same runner + rails
  agentlens journey show <trace.json>          print a saved journey trace
  agentlens journeys <venues.csv> [--out dir] [--only a,b] [--replay [dir]] [--screenshots] [--model m]
                                  one journey per venue, sequential; live when an API key is set, else replay
  agentlens journeys-index <journeys-dir>     rebuild journeys/index.json

  agentlens traffic <logfile> --format nginx|apache|cloudflare-json|vercel [--bookings file] [--out dir]
                                  classify visits (human / crawlers / AI fetchers / agent browsers), funnel,
                                  spoofed bots and booking attribution — offline. agentlens traffic --help

Options
  --json         print the JSON result only (no human summary)
  --out          write JSON to this file (scan) or directory (batch, default data/results)
  --only         batch: scan only these slugs
  -h, --help     show this help

Politeness: ≤ 8 GET requests per site, 400 ms apart, 12 s timeout, robots.txt respected
for anything beyond the homepage. No forms are ever submitted.

Journey safety rails (enforced in code): stop at availability; stop before any guest-details / login /
payment form; never click pay / confirm / checkout (or book / reserve / select once results show); only
date/party search forms are submitted; venue domain + known booking engines only; 40 steps / 4 min;
no personal data is ever typed. See README → "How journey safety works".`;

function arg(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, target, ...rest] = argv;
  if (cmd === "traffic") {
    // Phase 3 lives in @agentlens/traffic; resolved at runtime so the scanner builds on its own.
    const spec = "@agentlens/traffic/cli";
    const { runTrafficCli } = (await import(spec)) as { runTrafficCli: (argv: string[]) => Promise<number> };
    // Under `npm run … -w`, resolve the user's paths from where they typed the command.
    if (process.env.INIT_CWD) process.chdir(process.env.INIT_CWD);
    return runTrafficCli(argv.slice(1));
  }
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
  if (cmd === "journey") return journeyCmd(target, rest);
  if (cmd === "journeys") return journeysCmd(target, rest);
  if (cmd === "journeys-index") {
    const J = await import("./journey/journeys.js");
    const { count } = await J.rebuildJourneyIndex(target ?? "data/journeys");
    console.log(`Rebuilt ${target ?? "data/journeys"}/index.json from ${count} journeys`);
    return 0;
  }
  console.error(`Unknown command "${cmd}"\n\n${HELP}`);
  return 2;
}

async function withRenderer<T>(enabled: boolean, fn: (r?: import("./journey/sim.js").WireframeRenderer) => Promise<T>): Promise<T> {
  if (!enabled) return fn(undefined);
  const { createWireframeRenderer } = await import("./journey/wireframe.js");
  const r = await createWireframeRenderer();
  try {
    return await fn(r.render);
  } finally {
    await r.close();
  }
}

async function journeyCmd(target: string | undefined, rest: string[]): Promise<number> {
  const J = await import("./journey/journeys.js");
  if (target === "show") {
    const file = rest[0];
    if (!file) {
      console.error("journey show: missing <trace.json>");
      return 2;
    }
    console.log(J.formatTrace(JSON.parse(await readFile(file, "utf8"))));
    return 0;
  }
  const all = [target ?? "", ...rest];
  const replay = arg(all, "--replay");
  const log = (s: string) => console.log(s);
  if (replay) {
    const { loadScenario } = await import("./journey/sim.js");
    const file = existsSync(replay) ? replay : path.join("data", "replay", `${replay}.json`);
    const alt = path.join("..", "..", "data", "replay", `${replay}.json`);
    const scenario = await loadScenario(existsSync(file) ? file : alt);
    const trace = await withRenderer(all.includes("--screenshots"), (render) => J.runReplayJourney(scenario, { outDir: arg(all, "--out"), render, log }));
    console.log(J.formatTrace(trace));
    return 0;
  }
  if (!target || target.startsWith("--")) {
    console.error("journey: missing <url> (or --replay <slug>)\n\n" + HELP);
    return 2;
  }
  const type = arg(rest, "--type") as VenueType | undefined;
  if (type !== "hotel" && type !== "restaurant") {
    console.error("journey: --type hotel|restaurant is required");
    return 2;
  }
  if (!J.hasApiCredentials()) {
    console.error("journey: set ANTHROPIC_API_KEY for a live run, or try the offline demo: agentlens journey --replay capella-singapore");
    return 2;
  }
  const request = J.parseRequest(type, arg(rest, "--date"), arg(rest, "--party"), { checkout: arg(rest, "--checkout"), time: arg(rest, "--time") });
  const maxSeconds = arg(rest, "--max-seconds");
  const trace = await J.runLiveJourney(target, request, {
    model: arg(rest, "--model"),
    outDir: arg(rest, "--out"),
    maxSteps: arg(rest, "--max-steps") ? Number(arg(rest, "--max-steps")) : undefined,
    maxMs: maxSeconds ? Number(maxSeconds) * 1000 : undefined,
    allowDomains: arg(rest, "--allow")?.split(",").map((s) => s.trim()).filter(Boolean),
    headless: !rest.includes("--headed"),
    log,
  });
  console.log(J.formatTrace(trace));
  if (!arg(rest, "--out")) console.log("  (add --out dir to save trace.json and screenshots)\n");
  return 0;
}

async function journeysCmd(target: string | undefined, rest: string[]): Promise<number> {
  if (!target) {
    console.error("journeys: missing <venues.csv>\n\n" + HELP);
    return 2;
  }
  const J = await import("./journey/journeys.js");
  const outDir = arg(rest, "--out") ?? path.join(path.dirname(target), "journeys");
  const replayFlag = rest.includes("--replay");
  const replayArg = arg(rest, "--replay");
  const replayDir = replayArg && !replayArg.startsWith("--") ? replayArg : path.join(path.dirname(target), "replay");
  let mode: "live" | "replay" = replayFlag ? "replay" : "live";
  if (mode === "live" && !J.hasApiCredentials()) {
    console.log("No ANTHROPIC_API_KEY in the environment — running the offline replays instead.\n");
    mode = "replay";
  }
  const only = arg(rest, "--only")?.split(",").map((s) => s.trim()).filter(Boolean);
  const traces = await withRenderer(rest.includes("--screenshots") && mode === "replay", (render) =>
    J.runJourneyBatch(target, outDir, { mode, replayDir, only, render, model: arg(rest, "--model"), log: (s) => console.log(s) }),
  );
  console.log(`\nWrote ${traces.length} ${mode} journeys + index.json to ${outDir}`);
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
