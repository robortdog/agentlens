#!/usr/bin/env node
// Captures dashboard screenshots into docs/screenshots with headless Chrome/Edge (no Playwright needed).
// Usage: npm run build && npm run screenshots   (set CHROME_PATH to override the browser)
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./serve-static.mjs";

const CANDIDATES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);
const chrome = CANDIDATES.find((p) => existsSync(p));
if (!chrome) throw new Error("No Chrome/Edge found; set CHROME_PATH");

const PORT = 4399;
const out = path.resolve("docs/screenshots");
mkdirSync(out, { recursive: true });
const server = await startServer(path.resolve("apps/web/out"), PORT);
// A throwaway profile so headless Chrome never attaches to (or waits on) your running browser.
const profile = mkdtempSync(path.join(os.tmpdir(), "agentlens-shot-"));

const ALL = [
  ["leaderboard-light.png", "/", "light", 1440, 1500],
  ["leaderboard-dark.png", "/", "dark", 1440, 1500],
  ["venue-detail.png", "/venue/fullerton-hotel/", "light", 1440, 1900],
  ["venue-detail-dark.png", "/venue/odette/", "dark", 1440, 1900],
  ["research.png", "/research/", "light", 1440, 2700],
  ["mobile.png", "/", "light", 500, 1600],
  ["journeys.png", "/journeys/", "light", 1440, 1300],
  ["journey-timeline.png", "/journeys/capella-singapore/", "light", 1440, 1900],
  ["journey-timeline-dark.png", "/journeys/fullerton-hotel/", "dark", 1440, 2500],
  ["traffic-overview.png", "/traffic/", "light", 1440, 2400],
  ["traffic-hotel.png", "/traffic/harbourview-hotel/", "light", 1440, 3600],
  ["traffic-restaurant-dark.png", "/traffic/tanjong-table/", "dark", 1440, 3600],
  ["traffic-mobile.png", "/traffic/harbourview-hotel/", "light", 500, 2000],
];

// `npm run screenshots -- traffic` re-shoots only matching names.
const only = process.argv[2];
const SHOTS = only ? ALL.filter(([n]) => n.includes(only)) : ALL;
for (const [name, route, theme, w, h] of SHOTS) {
  const url = `http://localhost:${PORT}${route}?theme=${theme}`;
  // Async on purpose: the static server runs in this same process and must keep serving.
  await run(chrome, [
    "--headless=new",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    `--window-size=${w},${h}`,
    `--force-dark-mode=${theme === "dark"}`,
    "--virtual-time-budget=4000",
    `--screenshot=${path.join(out, name)}`,
    url,
  ], { timeout: 60_000 });
  console.log(`✓ ${name}  ${url}`);
}
server.close();
rmSync(profile, { recursive: true, force: true });
