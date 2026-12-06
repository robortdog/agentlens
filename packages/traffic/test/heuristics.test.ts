import "./no-network.js";
import test from "node:test";
import assert from "node:assert/strict";
import { sessionize } from "../src/sessions.js";
import { defaultSite } from "../src/site.js";
import { AGENT_THRESHOLD, parseBeacon, scoreAgentBrowser } from "../src/heuristics.js";
import { ipIn, reg, seq } from "./helpers.js";

const site = defaultSite("hotel", "test");
const cloud = ipIn("cloud-aws-ec2");

test("round-2 shaped agent browser (cloud IP, ~7 s regular gaps, straight to booking) is flagged with reasons", () => {
  const reqs = seq(["/", "/rooms", "/rooms/deluxe", "/book?engine=be.synxis.com&al_sid=t1"], [7.1, 7.3, 7.0], { ip: cloud });
  const [s] = sessionize(reqs, site);
  assert.equal(s.classification.class, "ai_agent_browser");
  assert.equal(s.classification.method, "heuristics");
  const signals = s.classification.reasons.map((r) => r.signal);
  for (const sig of ["datacenter-ip", "fast-pages", "regular-timing", "straight-to-booking"]) assert.ok(signals.includes(sig), sig);
  assert.ok(s.classification.agentProbability! >= AGENT_THRESHOLD && s.classification.agentProbability! < 1, "probabilistic, never certain");
});

test("a person browsing from a home connection stays human", () => {
  const reqs = seq(["/", "/rooms", "/offers", "/book?engine=be.synxis.com"], [45, 120, 30], { ip: "198.51.100.9" });
  const [s] = sessionize(reqs, site);
  assert.equal(s.classification.class, "human");
  assert.ok((s.classification.agentProbability ?? 0) < 0.35);
});

test("one weak signal alone (VPN in a data centre) is not enough", () => {
  const [s] = sessionize(seq(["/", "/rooms"], 60, { ip: cloud }), site);
  assert.equal(s.classification.class, "human");
  assert.ok(s.classification.reasons.some((r) => r.signal === "datacenter-ip"));
});

test("snippet beacons: webdriver flag is strong evidence; zero interaction contributes", () => {
  const r = scoreAgentBrowser({ ip: "198.51.100.9", userAgent: "Mozilla/5.0 Chrome/143.0.0.0", pages: [], assets: 3, beacons: [parseBeacon("/_al/b?p=/&wd=1&ix=0&vw=1280&vh=720")!], logHasAssets: true }, reg);
  assert.ok(r.probability >= AGENT_THRESHOLD);
  assert.deepEqual(r.reasons.map((x) => x.signal).sort(), ["default-viewport", "no-interaction", "webdriver"]);
});

test("HeadlessChrome is scored as an agent browser, not dumped into unknown bots", () => {
  const ua = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/143.0.0.0 Safari/537.36";
  const [s] = sessionize(seq(["/", "/rooms"], 30, { ip: cloud, userAgent: ua }), site);
  assert.equal(s.classification.class, "ai_agent_browser");
});

test("missing Accept-Language / client hints count only when the log keeps headers", () => {
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
  const withHeaders = scoreAgentBrowser({ ip: "198.51.100.9", userAgent: ua, pages: [], assets: 0, beacons: [], headers: {}, logHasAssets: false }, reg);
  assert.deepEqual(withHeaders.reasons.map((r) => r.signal), ["no-accept-language", "no-client-hints"]);
  const noHeaders = scoreAgentBrowser({ ip: "198.51.100.9", userAgent: ua, pages: [], assets: 0, beacons: [], logHasAssets: false }, reg);
  assert.equal(noHeaders.reasons.length, 0);
});

test("cloud ASN from the log counts as a data-centre signal", () => {
  const r = scoreAgentBrowser({ ip: "h:abc", userAgent: "Mozilla/5.0", asn: 16509, pages: [], assets: 0, beacons: [], logHasAssets: false }, reg);
  assert.match(r.reasons[0].detail, /Amazon/);
});
