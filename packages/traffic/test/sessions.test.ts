import "./no-network.js";
import test from "node:test";
import assert from "node:assert/strict";
import { findHandoff, sessionize } from "../src/sessions.js";
import { defaultSite } from "../src/site.js";
import { buildReport } from "../src/report.js";
import { renderHtml } from "../src/html.js";
import { ipIn, rec, seq } from "./helpers.js";

const hotel = defaultSite("hotel", "Test Hotel");

test("sessions split on IP + UA and after 30 minutes of silence", () => {
  const a = seq(["/", "/rooms"], 60, { ip: "198.51.100.1" });
  const b = seq(["/", "/offers"], 60, { ip: "198.51.100.1" }, Date.parse("2026-11-20T03:00:00Z"));
  const c = seq(["/"], 60, { ip: "198.51.100.2" });
  const sessions = sessionize([...b, ...c, ...a], hotel);
  assert.equal(sessions.length, 3);
  assert.deepEqual(sessions.filter((s) => s.ip === "198.51.100.1").map((s) => s.pages), [["/", "/rooms"], ["/", "/offers"]]);
});

test("funnel: landing → content → handoff → confirmation; assets and beacons are not pages", () => {
  const reqs = seq(["/", "/assets/site.css", "/_al/b?p=/&ix=4", "/rooms/deluxe", "/book?engine=be.synxis.com&al_sid=abc", "/booking/confirmation?ref=1"], [40, 1, 30, 50, 600]);
  const [s] = sessionize(reqs, hotel);
  assert.deepEqual(s.pages, ["/", "/rooms/deluxe", "/book", "/booking/confirmation"]);
  assert.deepEqual(s.funnel, { landing: true, content: true, handoff: true, confirmation: true });
  assert.equal(s.handoffs.length, 1, "the confirmation page is not a second handoff");
  assert.equal(s.handoffs[0].token, "abc");
  assert.equal(s.handoffs[0].engine, "be.synxis.com");
});

test("handoff detection: engine URL in the query string, restaurant paths, failed requests ignored", () => {
  const r = defaultSite("restaurant");
  assert.equal(findHandoff(rec({ path: "/go/?to=https%3A%2F%2Fwww.sevenrooms.com%2Freservations%2Fx" }), r)?.engine, "www.sevenrooms.com");
  assert.ok(findHandoff(rec({ path: "/reservations" }), r));
  assert.equal(findHandoff(rec({ path: "/reservations", status: 404 }), r), null);
  assert.equal(findHandoff(rec({ path: "/menu" }), r), null);
});

test("people arriving from an AI answer are humans with an aiReferral", () => {
  const [s] = sessionize(seq(["/rooms", "/offers"], 50, { referer: "https://chatgpt.com/" }), hotel);
  assert.equal(s.classification.class, "human");
  assert.equal(s.aiReferral, "ChatGPT");
});

test("report: per-class counts, funnel, spoofs, top pages and HTML render", () => {
  const gptUa = "Mozilla/5.0 (compatible; GPTBot/1.4; +https://openai.com/gptbot)";
  const reqs = [
    ...seq(["/", "/rooms", "/book?engine=be.synxis.com&al_sid=t1"], [40, 60], { ip: "198.51.100.3" }),
    ...seq(["/robots.txt", "/rooms", "/offers"], 2, { ip: ipIn("openai-gptbot"), userAgent: gptUa }),
    ...seq(["/", "/rooms"], 1, { ip: ipIn("cloud-aws-ec2"), userAgent: gptUa }),
  ];
  const sessions = sessionize(reqs, hotel);
  const r = buildReport(sessions, { site: hotel, input: "t.log", format: "nginx", records: reqs.length, parseErrors: 0, generatedAt: "2026-12-06T00:00:00Z" });
  assert.equal(r.classes.human.sessions, 1);
  assert.equal(r.classes.ai_training_crawler.sessions, 1);
  assert.equal(r.classes.unknown_bot.sessions, 1);
  assert.equal(r.funnel.human.handoff, 1);
  assert.equal(r.spoofs.length, 1);
  assert.equal(r.spoofs[0].claimed, "GPTBot");
  assert.deepEqual(r.bots[0].verification, { verified: 1 });
  assert.equal(r.topPages.ai_training_crawler[0].path, "/offers");
  const html = renderHtml({ ...r, meta: { ...r.meta, site: "<script>x</script>" } });
  assert.ok(html.includes("&lt;script&gt;"), "HTML escapes report strings");
  assert.ok(!html.includes("SYNTHETIC DEMO DATA"));
  assert.ok(renderHtml({ ...r, meta: { ...r.meta, synthetic: true } }).includes("SYNTHETIC DEMO DATA"));
});
