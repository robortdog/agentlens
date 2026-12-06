import { test } from "node:test";
import assert from "node:assert/strict";
import { scan } from "../src/scan.js";
import { gradeFor, scoreScan } from "../src/score.js";
import { parseCsv, toLeaderboard, toVenues } from "../src/batch.js";
import { formatSummary } from "../src/report.js";
import { AGENT_UA, BROWSER_UA } from "../src/http.js";
import { fakeFetcher, fixture } from "./helpers.js";

const BASE = "https://www.odessa.example";

function restaurantSite() {
  return fakeFetcher({
    [`${BASE}/robots.txt`]: () => ({ status: 200, body: `User-agent: *\nAllow: /\nSitemap: ${BASE}/sitemap.xml\n` }),
    [`${BASE}/`]: (ua, accept) =>
      accept.startsWith("text/markdown")
        ? { status: 200, body: "# Odessa\n\nModern French.", headers: { "content-type": "text/markdown; charset=utf-8" } }
        : { status: 200, body: fixture("restaurant-home.html"), headers: { "content-type": "text/html" } },
    [`${BASE}/llms.txt`]: () => ({ status: 200, body: fixture("llms.txt"), headers: { "content-type": "text/plain" } }),
    [`${BASE}/sitemap.xml`]: () => ({ status: 200, body: fixture("sitemap.xml"), headers: { "content-type": "application/xml" } }),
    [`${BASE}/reservations`]: () => ({ status: 200, body: fixture("restaurant-reservations.html") }),
  });
}

test("end-to-end scan of a well-prepared restaurant (no network)", async () => {
  const f = restaurantSite();
  const r = await scan("www.odessa.example", { fetcher: f, delayMs: 0, now: () => new Date("2026-12-06T00:00:00Z") });
  assert.equal(r.scannedAt, "2026-12-06T00:00:00.000Z");
  assert.equal(r.booking.primary?.id, "sevenrooms");
  assert.equal(r.booking.reservationPage.fetched, true);
  assert.equal(r.discovery.llmsTxt.found, true);
  assert.equal(r.discovery.markdown.supported, true);
  assert.equal(r.discovery.sitemap.source, "robots");
  assert.equal(r.access.verdict, "open");
  assert.equal(r.score.total, 100);
  assert.equal(r.score.grade, "A");
  assert.equal(r.score.fixes.length, 0);
  // polite: one robots, two homepage probes, llms, markdown, sitemap, reservation page
  assert.equal(r.requests, 7);
  assert.ok(f.calls.some((c) => c.ua === BROWSER_UA));
  assert.ok(f.calls.some((c) => c.ua === AGENT_UA));
  assert.match(formatSummary(r), /SevenRooms/);
});

test("respects robots.txt for the reservation page and flags blocked booking paths", async () => {
  const f = fakeFetcher({
    [`${BASE}/robots.txt`]: () => ({ status: 200, body: "User-agent: *\nDisallow: /reservations\n" }),
    [`${BASE}/`]: () => ({ status: 200, body: fixture("restaurant-home.html") }),
  });
  const r = await scan(`${BASE}/`, { fetcher: f, delayMs: 0 });
  assert.equal(r.booking.reservationPage.fetched, false);
  assert.equal(r.booking.reservationPage.skippedReason, "disallowed by robots.txt");
  assert.ok(!f.calls.some((c) => c.url === `${BASE}/reservations`));
  const paths = r.score.checks.find((c) => c.id === "booking.paths-allowed")!;
  assert.equal(paths.status, "fail");
  assert.ok(r.score.fixes.some((x) => x.checkId === "booking.paths-allowed"));
});

test("a site that challenges declared agents loses access points", async () => {
  const f = fakeFetcher({
    [`${BASE}/`]: (ua) =>
      ua === AGENT_UA
        ? { status: 403, body: fixture("cloudflare-challenge.html"), headers: { "cf-mitigated": "challenge", server: "cloudflare" } }
        : { status: 200, body: fixture("hotel-home.html"), headers: { server: "cloudflare" } },
  });
  const r = await scan(BASE, { fetcher: f, delayMs: 0 });
  assert.equal(r.access.verdict, "agent-challenged");
  assert.equal(r.access.cdn, "Cloudflare");
  assert.equal(r.booking.primary?.id, "synxis");
  const reach = r.score.checks.find((c) => c.id === "access.agent-reachable")!;
  assert.equal(reach.points, 3);
});

test("request budget caps the number of requests", async () => {
  const f = restaurantSite();
  const r = await scan(BASE, { fetcher: f, delayMs: 0, budget: 3 });
  assert.equal(f.calls.length, 3);
  assert.equal(r.requests, 3);
});

test("score is bounded, categories sum to 100, grades map to tiers", () => {
  const empty = scoreScan({
    robots: { found: false, status: 404, sitemaps: [], agents: [], bookingPathsChecked: [], bookingPathsDisallowedForAll: [] },
    discovery: { llmsTxt: { found: false, status: 404, bytes: 0, url: "" }, markdown: { supported: false, contentType: null }, sitemap: { found: false, url: null, source: null } },
    schema: { jsonLdBlocks: 0, parseErrors: 0, allTypes: [], relevant: [], best: null },
    booking: { primary: null, engines: [], kind: "none", reservationPage: { url: null, fetched: false, status: null }, contact: { phone: false, email: false }, agentNotes: [] },
    access: {
      browser: { label: "b", userAgent: "", status: 200, blocked: false, challenge: false, vendor: null, markers: [], bytes: 1 },
      agent: { label: "a", userAgent: "", status: 200, blocked: false, challenge: false, vendor: null, markers: [], bytes: 1 },
      verdict: "open",
      cdn: null,
    },
  });
  assert.equal(empty.max, 100);
  const sum = Object.values(empty.byCategory).reduce((s, c) => s + c.max, 0);
  assert.equal(sum, 100);
  assert.ok(empty.total >= 0 && empty.total <= 100);
  assert.equal(gradeFor(85).grade, "A");
  assert.equal(gradeFor(10).tier, "Invisible to agents");
});

test("CSV parsing handles quotes and builds a sorted leaderboard", () => {
  const rows = parseCsv('slug,name,type,url,cloudflare_score,notes\r\na,"Hotel, The",hotel,https://a.example,25,"say ""hi"""\r\n');
  assert.equal(rows[0].name, "Hotel, The");
  assert.equal(rows[0].notes, 'say "hi"');
  const v = toVenues(rows);
  assert.equal(v[0].cloudflareScore, 25);
  assert.throws(() => toVenues([{ slug: "x", name: "x", type: "bar", url: "" }]));
  assert.deepEqual(toLeaderboard([]), []);
});

test("robots.txt that cannot be fetched is unverified, not a free pass", async () => {
  const f = fakeFetcher({
    [`${BASE}/robots.txt`]: () => ({ status: 503, body: "busy" }),
    [`${BASE}/`]: () => ({ status: 200, body: fixture("hotel-home.html") }),
  });
  const r = await scan(BASE, { fetcher: f, delayMs: 0 });
  const ua = r.score.checks.find((c) => c.id === "access.robots-user-agents")!;
  assert.equal(ua.points, 0);
  assert.match(ua.detail, /unverified/);
});

test("a booking URL on the venue host that robots disallows fails the booking-paths check", async () => {
  const f = fakeFetcher({
    [`${BASE}/robots.txt`]: () => ({ status: 200, body: "User-agent: *\nDisallow: /*?offerCode=\n" }),
    [`${BASE}/`]: () => ({ status: 200, body: `<a href="${BASE}/booking/search.html?offerCode=&flow=tf">Book</a>` }),
  });
  const r = await scan(BASE, { fetcher: f, delayMs: 0, venue: { name: "X", type: "hotel", slug: "x" } });
  assert.equal(r.booking.primary?.id, "own");
  assert.ok(r.robots.bookingPathsDisallowedForAll.includes("/booking/search.html?offerCode=&flow=tf"));
  assert.equal(r.score.checks.find((c) => c.id === "booking.paths-allowed")!.status, "fail");
});
