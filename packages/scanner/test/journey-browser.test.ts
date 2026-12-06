/**
 * Real Chromium (Playwright) against a local fixture site — the live driver and the rails end to end, no internet.
 * Skipped when Playwright's Chromium is not installed (`npx playwright install chromium`).
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import { runJourney } from "../src/journey/runner.js";
import { PlaywrightDriver } from "../src/journey/browser.js";
import { ScriptedPolicy } from "../src/journey/sim.js";
import type { ScriptStep } from "../src/journey/sim.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(here, "fixtures", "journey-site");

let chromiumPath = "";
try {
  const { chromium } = await import("playwright");
  chromiumPath = chromium.executablePath();
} catch {
  chromiumPath = "";
}
const skip = !chromiumPath || !existsSync(chromiumPath) ? "Playwright Chromium not installed" : false;

let server: http.Server;
let port = 0;
const hits: string[] = [];

before(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    hits.push(`${req.method} ${req.headers.host?.split(":")[0]} ${url.pathname}`);
    const file = path.join(SITE, url.pathname === "/" ? "index.html" : path.basename(url.pathname));
    if (!existsSync(file)) {
      res.writeHead(404, { "content-type": "text/html" }).end("<h1>not found</h1>");
      return;
    }
    const body = readFileSync(file, "utf8").replaceAll("OTA_URL", `http://127.0.0.1:${port}/ota.html`);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(body);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});
after(() => new Promise<void>((r) => server.close(() => r())));

const REQ = { type: "hotel" as const, date: "2026-12-20", checkout: "2026-12-22", party: 2 };

async function journey(start: string, script: ScriptStep[], outDir?: string) {
  hits.length = 0;
  return runJourney({
    url: `http://localhost:${port}${start}`,
    request: REQ,
    driver: new PlaywrightDriver({ headless: true }),
    policy: new ScriptedPolicy(script),
    outDir,
    maxMs: 60_000,
  });
}

test("browser: search widget → live room list → stops; nothing past the results is clicked", { skip, timeout: 90_000 }, async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), "agentlens-journey-"));
  try {
    const t = await journey(
      "/",
      [
        { kind: "type", name: "Check-in date", value: "2026-12-20" },
        { kind: "type", name: "Check-out date", value: "2026-12-22" },
        { kind: "select", name: "Adults", value: "2" },
        { name: "Check availability" },
        { name: "Select room" }, // the rails must refuse this
      ],
      out,
    );
    assert.equal(t.outcome, "reached_availability", t.outcomeDetail);
    assert.match(t.steps.at(-1)!.guard.rule ?? "", /results_reached/);
    assert.ok(t.steps.some((s) => /rooms\.html\?checkin=2026-12-20&checkout=2026-12-22&adults=2/.test(s.url)), "search widget was submitted with the request");
    assert.ok(!hits.some((h) => h.includes("/guest.html")), "guest-details page never loaded");
    assert.equal(t.availability?.fromPrice, "SGD 420");
    const shots = (await readdir(out)).filter((f) => f.endsWith(".jpg"));
    assert.ok(shots.length >= 4, `screenshots: ${shots.join(",")}`);
    assert.ok((await readdir(out)).includes("trace.json"));
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test("browser: guest-details form → stopped_at_pii_gate before anything is typed or submitted", { skip, timeout: 60_000 }, async () => {
  const t = await journey("/guest.html", [{ kind: "type", name: "First name", value: "Alex" }]);
  assert.equal(t.outcome, "stopped_at_pii_gate");
  assert.equal(t.steps.length, 1);
  assert.ok(!hits.some((h) => h.includes("/pay")));
});

test("browser: newsletter email box is never filled; its form is never submitted", { skip, timeout: 60_000 }, async () => {
  const t = await journey("/", [
    { kind: "type", name: "Newsletter email", value: "2026-12-20" },
    { name: "Subscribe" },
    { finish: { outcome: "gave_up" } },
  ]);
  assert.equal(t.steps[1].guard.rule, "pii_value");
  assert.equal(t.steps[2].guard.rule, "form_submit");
  assert.ok(!hits.some((h) => h.includes("/subscribe")));
});

test("browser: off-allowlist link refused; JS redirect off-allowlist aborted at the network layer", { skip, timeout: 60_000 }, async () => {
  const t = await journey("/", [{ name: "Compare prices" }, { name: "Special offers" }, { kind: "wait", ms: 500 }]);
  assert.equal(t.steps[1].guard.rule, "domain_allowlist");
  assert.equal(t.outcome, "gave_up");
  assert.equal(t.safety.at(-1)?.rule, "domain_allowlist");
  assert.ok(!hits.some((h) => h.includes("/ota.html")), "the OTA page was never requested");
});
