import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseBookingsCsv, parseBookingsJson } from "./attribution.js";
import { renderHtml } from "./html.js";
import { CLASS_LABEL } from "./labels.js";
import { LOG_FORMATS, parseLog, type LogFormat } from "./parsers/index.js";
import { defaultRegistry } from "./registry.js";
import { buildReport, type TrafficReport } from "./report.js";
import { sessionize } from "./sessions.js";
import { mergeSite, type SiteConfig } from "./site.js";
import { FUNNEL_STEPS, TRAFFIC_CLASSES } from "./types.js";
import { resolveRdns } from "./verify.js";
import type { KeyDirectories } from "./webbotauth.js";

export const TRAFFIC_HELP = `agentlens traffic — who is visiting: people, crawlers, or AI agents?

Usage
  agentlens traffic <logfile> --format nginx|apache|cloudflare-json|vercel
                    [--site site.json] [--type hotel|restaurant] [--name "Site name"]
                    [--bookings bookings.csv|bookings.ndjson] [--window 45]
                    [--out dir] [--json] [--html] [--rdns] [--keys key-directories.json] [--synthetic]

  --format     log format (nginx/apache = Combined Log Format, optionally with key="value" extras)
  --site       JSON funnel config (landing / content / handoff / confirmation regexes, engines, tokenParam)
  --bookings   booking-engine export (CSV) or webhook events (NDJSON / JSON array) to attribute
  --window     minutes between a handoff and a booking for time-window attribution (default 45)
  --out        write <name>.report.json and <name>.report.html into this directory
  --json       print the JSON report to stdout instead of the summary
  --rdns       verify rDNS-only bots with forward-confirmed reverse DNS (network; off by default)
  --keys       Web Bot Auth key directories saved locally: { "https://chatgpt.com": { "keys": [JWK…] } }
  --synthetic  mark the report as synthetic demo data

Nothing leaves your machine unless you pass --rdns. Classification uses data/bots.json and
data/ip-ranges.json (refresh with: npm run refresh -w @agentlens/traffic).`;

function arg(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

export function formatSummary(r: TrafficReport): string {
  const out: string[] = [];
  const total = r.meta.sessions || 1;
  out.push(`\n${r.meta.synthetic ? "[SYNTHETIC DEMO DATA] " : ""}AI traffic · ${r.meta.site}  (${r.meta.records} requests, ${r.meta.sessions} sessions, ${r.meta.from?.slice(0, 10)} → ${r.meta.to?.slice(0, 10)})`);
  if (r.meta.parseErrors) out.push(`  ${r.meta.parseErrors} line(s) could not be parsed`);
  out.push("");
  out.push(`  ${"Class".padEnd(28)}${"Sessions".padStart(9)}${"Share".padStart(7)}   ${["Visit", "Content", "Handoff", "Confirm"].map((s) => s.padStart(9)).join("")}${r.attribution ? "  Bookings".padStart(10) : ""}`);
  for (const c of TRAFFIC_CLASSES) {
    const k = r.classes[c];
    if (!k.sessions && !(r.attribution?.byClass[c].bookings ?? 0)) continue;
    out.push(
      `  ${CLASS_LABEL[c].en.padEnd(28)}${String(k.sessions).padStart(9)}${`${Math.round((k.sessions / total) * 100)}%`.padStart(7)}   ${FUNNEL_STEPS.map((s) => String(r.funnel[c][s]).padStart(9)).join("")}${r.attribution ? String(r.attribution.byClass[c].bookings).padStart(10) : ""}`,
    );
  }
  if (r.possibleAgents) out.push(`\n  + ${r.possibleAgents} human session(s) with agent-browser probability 35–59% (counted as human)`);
  if (r.spoofs.length) {
    out.push(`\n  Spoofed vendor User-Agents (${r.spoofs.reduce((n, s) => n + s.sessions, 0)} sessions):`);
    for (const s of r.spoofs.slice(0, 8)) out.push(`    ${s.claimed.padEnd(18)} ${s.ip.padEnd(18)} ${String(s.requests).padStart(4)} req  ${s.reason}`);
  }
  if (r.agentBrowsers.length) {
    out.push(`\n  Agent-browser sessions (top ${Math.min(5, r.agentBrowsers.length)} of ${r.agentBrowsers.length}):`);
    for (const a of r.agentBrowsers.slice(0, 5)) out.push(`    ${Math.round(a.probability * 100)}%  ${a.label}  ${a.pages.slice(0, 4).join(" → ")}\n         ${a.reasons.map((x) => x.signal).join(", ")}`);
  }
  if (r.aiReferrals.length) out.push(`\n  People arriving from AI answers: ${r.aiReferrals.map((x) => `${x.source} ${x.sessions}`).join(", ")}`);
  if (r.attribution) {
    const a = r.attribution;
    out.push(`\n  Bookings: ${a.bookings}, attributed ${a.attributed} (token ${a.byMethod.token}, confirmation ${a.byMethod.confirmation}, time-window ${a.byMethod["time-window"]}, none ${a.byMethod.none})`);
  }
  out.push("\n  Agent-browser labels are probabilistic (heuristics); see reasons in the JSON/HTML report.\n");
  return out.join("\n");
}

export async function runTrafficCli(argv: string[]): Promise<number> {
  const [file, ...rest] = argv;
  if (!file || file === "-h" || file === "--help") {
    console.log(TRAFFIC_HELP);
    return file ? 0 : 2;
  }
  const format = (arg(rest, "--format") ?? "nginx") as LogFormat;
  if (!LOG_FORMATS.includes(format)) {
    console.error(`Unknown --format ${format}. Use one of: ${LOG_FORMATS.join(", ")}`);
    return 2;
  }
  const siteFile = arg(rest, "--site");
  const siteJson: Partial<SiteConfig> = siteFile ? JSON.parse(await readFile(siteFile, "utf8")) : {};
  const type = (arg(rest, "--type") as SiteConfig["type"]) ?? siteJson.type;
  const site = mergeSite({ ...siteJson, type, name: arg(rest, "--name") ?? siteJson.name ?? path.basename(file).replace(/\.(log|ndjson|jsonl?|txt)$/i, "") });

  const { records, errors } = parseLog(await readFile(file, "utf8"), format);
  if (!records.length) {
    console.error(`No requests parsed from ${file} as ${format}${errors[0] ? ` (line ${errors[0].line}: ${errors[0].reason})` : ""}`);
    return 1;
  }
  const keysFile = arg(rest, "--keys");
  const keys: KeyDirectories | undefined = keysFile ? JSON.parse(await readFile(keysFile, "utf8")) : undefined;
  let rdns;
  if (rest.includes("--rdns")) {
    const reg = defaultRegistry();
    const ips = [...new Set(records.filter((r) => reg.matchUserAgent(r.userAgent)?.bot.rdns?.length).map((r) => r.ip))];
    console.error(`Resolving reverse DNS for ${ips.length} IP(s)…`);
    rdns = await resolveRdns(ips);
  }
  const sessions = sessionize(records, site, { rdns, keys });

  const bookingsFile = arg(rest, "--bookings");
  const bookingsText = bookingsFile ? await readFile(bookingsFile, "utf8") : undefined;
  const bookings = bookingsText == null ? undefined : /\.csv$/i.test(bookingsFile!) ? parseBookingsCsv(bookingsText) : parseBookingsJson(bookingsText);

  const report = buildReport(sessions, {
    site,
    input: path.basename(file),
    format,
    records: records.length,
    parseErrors: errors.length,
    bookings,
    synthetic: rest.includes("--synthetic"),
    attributionWindowMinutes: arg(rest, "--window") ? Number(arg(rest, "--window")) : undefined,
  });

  const outDir = arg(rest, "--out");
  if (outDir) {
    await mkdir(outDir, { recursive: true });
    const base = path.join(outDir, site.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
    await writeFile(`${base}.report.json`, JSON.stringify(report, null, 2) + "\n");
    await writeFile(`${base}.report.html`, renderHtml(report));
    console.error(`Wrote ${base}.report.json and ${base}.report.html`);
  } else if (rest.includes("--html")) {
    console.log(renderHtml(report));
    return 0;
  }
  if (rest.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else console.log(formatSummary(report));
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  // `npm run traffic -- <file>` runs inside the workspace; resolve paths from where the user typed it.
  if (process.env.INIT_CWD) process.chdir(process.env.INIT_CWD);
  runTrafficCli(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
}
