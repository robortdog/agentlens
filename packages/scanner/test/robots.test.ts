import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedForScanner, analyzeRobots, groupFor, isAllowed, parseRobots } from "../src/checks/robots.js";
import { fixture } from "./helpers.js";

test("parses groups with multiple user-agents and sitemaps", () => {
  const p = parseRobots(fixture("robots-hotel.txt"));
  assert.equal(p.groups.length, 4);
  assert.deepEqual(p.groups[1].agents, ["gptbot", "google-extended"]);
  assert.deepEqual(p.sitemaps, ["https://www.grandmarina.example/sitemap.xml"]);
});

test("longest match wins, Allow wins ties, wildcards and $ anchors", () => {
  const p = parseRobots(fixture("robots-hotel.txt"));
  const star = groupFor(p, "SomeBot").group;
  assert.equal(isAllowed(star, "/"), true);
  assert.equal(isAllowed(star, "/booking/"), false);
  assert.equal(isAllowed(star, "/booking/step1"), false);
  assert.equal(isAllowed(star, "/booking/info"), true);
  assert.equal(isAllowed(star, "/booking/info/more"), false);
  assert.equal(isAllowed(star, "/rooms?session=abc"), false);
  assert.equal(isAllowed(parseRobots("User-agent: *\nDisallow: /a\nAllow: /a").groups[0], "/a"), true);
});

test("empty Disallow allows everything", () => {
  const p = parseRobots("User-agent: *\nDisallow:\n");
  assert.equal(isAllowed(groupFor(p, "x").group, "/booking"), true);
});

test("classifies AI agents: training blocked, user agent allowed by own group, others fall back to *", () => {
  const r = analyzeRobots(fixture("robots-hotel.txt"), 200, ["/reserve-a-room"]);
  const by = Object.fromEntries(r.agents.map((a) => [a.token, a]));
  assert.equal(by["GPTBot"].blockedSite, true);
  assert.equal(by["GPTBot"].matchedGroup, "GPTBot");
  assert.equal(by["Google-Extended"].blockedSite, true);
  assert.equal(by["ChatGPT-User"].blockedSite, false);
  assert.deepEqual(by["ChatGPT-User"].blockedBookingPaths, []);
  // Perplexity-User has no own group → "*" → /booking is disallowed
  assert.equal(by["Perplexity-User"].matchedGroup, "*");
  assert.equal(by["Perplexity-User"].blockedBookingPaths.includes("/booking"), false); // "/booking" ≠ "/booking/"
  assert.ok(r.bookingPathsChecked.includes("/reserve-a-room"));
  assert.deepEqual(r.bookingPathsDisallowedForAll, ["/booking/"]);
});

test("booking path with trailing slash is disallowed for *", () => {
  const r = analyzeRobots("User-agent: *\nDisallow: /booking\n", 200);
  assert.ok(r.bookingPathsDisallowedForAll.includes("/booking"));
  const pu = r.agents.find((a) => a.token === "Perplexity-User")!;
  assert.ok(pu.blockedBookingPaths.includes("/booking"));
});

test("missing robots.txt allows everyone", () => {
  const r = analyzeRobots(null, 404);
  assert.equal(r.found, false);
  assert.ok(r.agents.every((a) => !a.blockedSite));
});

test("scanner respects robots for our own token", () => {
  assert.equal(allowedForScanner("User-agent: AgentLens\nDisallow: /reservations\n", "/reservations"), false);
  assert.equal(allowedForScanner("User-agent: *\nDisallow: /reservations\n", "/reservations"), false);
  assert.equal(allowedForScanner(null, "/reservations"), true);
});
