import "./no-network.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { sessionize } from "../src/sessions.js";
import { defaultSite } from "../src/site.js";
import { parseLog } from "../src/parsers/index.js";

const SRC = readFileSync(new URL("../../../snippet/agentlens.js", import.meta.url), "utf8");

test("snippet stays under 3 KB and sets no cookies / storage", () => {
  assert.ok(Buffer.byteLength(SRC) < 3072, `${Buffer.byteLength(SRC)} bytes`);
  assert.doesNotMatch(SRC, /document\.cookie|localStorage|sessionStorage|indexedDB/);
});

function runSnippet(opts: { webdriver?: boolean; gpc?: boolean } = {}) {
  const beacons: string[] = [];
  const handlers: Record<string, ((e?: unknown) => void)[]> = {};
  const on = (t: string, f: (e?: unknown) => void) => (handlers[t] ??= []).push(f);
  const window = { innerWidth: 1280, innerHeight: 720, outerWidth: 1280, addEventListener: on, crypto: { getRandomValues: (a: Uint8Array) => a.fill(171) } };
  const document = { currentScript: { dataset: { endpoint: "/_al/b" } }, referrer: "https://chatgpt.com/c/123", visibilityState: "visible", addEventListener: on };
  const navigator = { userAgent: "Mozilla/5.0 Chrome/143.0.0.0", webdriver: !!opts.webdriver, globalPrivacyControl: !!opts.gpc, sendBeacon: (u: string) => (beacons.push(u), true) };
  vm.runInNewContext(SRC, { window, document, navigator, location: { pathname: "/rooms", href: "https://hotel.example/rooms" }, URL, Date, Image: class {}, Uint8Array, Object, encodeURIComponent });
  return { beacons, fire: (t: string, e?: unknown) => handlers[t]?.forEach((f) => f(e)) };
}

test("snippet sends one beacon per page view with path, referrer domain and automation markers", () => {
  const s = runSnippet({ webdriver: true });
  s.fire("pointerdown");
  s.fire("pagehide");
  s.fire("pagehide");
  assert.equal(s.beacons.length, 1);
  const q = new URLSearchParams(s.beacons[0].split("?")[1]);
  assert.equal(q.get("p"), "/rooms");
  assert.equal(q.get("r"), "chatgpt.com", "referrer reduced to its domain");
  assert.equal(q.get("wd"), "1");
  assert.equal(q.get("ix"), "1");
});

test("snippet tags booking-engine links with a one-off token and records the handoff", () => {
  const s = runSnippet();
  const a = { href: "https://be.synxis.com/?hotel=1" };
  s.fire("click", { target: { closest: () => a } });
  assert.match(a.href, /al_sid=abababababababab/);
  const q = new URLSearchParams(s.beacons[0].split("?")[1]);
  assert.equal(q.get("h"), "1");
  assert.equal(q.get("e"), "be.synxis.com");
});

test("snippet does nothing under Global Privacy Control by default", () => {
  const s = runSnippet({ gpc: true });
  s.fire("pagehide");
  assert.equal(s.beacons.length, 0);
});

test("collector-only logs (hashed IPs, beacons only) still give sessions, handoffs and a datacenter signal", () => {
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
  const line = (t: string, path: string) => `h:9f2c1a7b3d4e5f60 - - [20/Nov/2026:02:00:${t} +0000] "GET ${path} HTTP/1.1" 204 0 "-" "${ua}" accept_language="en-US" sec_ch_ua="present" datacenter="aws"`;
  const log = [line("00", "/_al/b?p=/&ix=0&vw=1280&vh=720&wd=0&hl=0"), line("07", "/_al/b?p=/rooms&ix=0&vw=1280&vh=720&wd=0&hl=0"), line("14", "/_al/b?p=/rooms&h=1&e=be.synxis.com&s=tok1")].join("\n");
  const [s] = sessionize(parseLog(log, "nginx").records, defaultSite("hotel"));
  assert.deepEqual(s.pages, ["/", "/rooms"]);
  assert.equal(s.handoffs[0].token, "tok1");
  assert.equal(s.funnel.handoff, true);
  assert.equal(s.classification.class, "ai_agent_browser");
  assert.ok(s.classification.reasons.some((r) => r.signal === "datacenter-ip"));
});
