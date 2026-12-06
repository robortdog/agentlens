import "./no-network.js";
import test from "node:test";
import assert from "node:assert/strict";
import { attributeBookings, parseBookingsCsv, parseBookingsJson } from "../src/attribution.js";
import { sessionize } from "../src/sessions.js";
import { defaultSite } from "../src/site.js";
import { ipIn, seq } from "./helpers.js";

const site = defaultSite("hotel");
const T = (m: number) => new Date(Date.parse("2026-11-20T02:00:00Z") + m * 60_000).toISOString();

// Human A hands off with token tokA at ~+2 min; agent browser B hands off (no token echoed) at ~+30 s;
// human C hands off at +60 min; human D only hits the confirmation page at +200 min.
const sessions = sessionize(
  [
    ...seq(["/", "/rooms", "/book?engine=be.synxis.com&al_sid=tokA"], [50, 70], { ip: "198.51.100.1" }),
    ...seq(["/", "/rooms", "/rooms/suite", "/book?engine=be.synxis.com&al_sid=tokB"], [7, 7.2, 7.1], { ip: ipIn("cloud-aws-ec2") }),
    ...seq(["/", "/book?engine=be.synxis.com"], 40, { ip: "198.51.100.3" }, Date.parse(T(60))),
    ...seq(["/booking/confirmation?ref=X"], 1, { ip: "198.51.100.4" }, Date.parse(T(200))),
  ],
  site,
);

test("fixture sessions are what the attribution tests assume", () => {
  assert.deepEqual(sessions.map((s) => s.classification.class).sort(), ["ai_agent_browser", "human", "human", "human"]);
});

test("token match wins with high confidence", () => {
  const a = attributeBookings(sessions, [{ id: "b1", time: T(20), token: "tokA", engine: "be.synxis.com", value: 500 }]);
  assert.equal(a.rows[0].method, "token");
  assert.equal(a.rows[0].confidence, 0.95);
  assert.equal(a.byClass.human.bookings, 1);
  assert.equal(a.byClass.human.highConfidence, 1);
  assert.equal(a.byClass.human.value, 500);
});

test("confirmation-page hit within ±10 min", () => {
  const a = attributeBookings(sessions, [{ id: "b2", time: T(205) }]);
  assert.equal(a.rows[0].method, "confirmation");
  assert.equal(a.rows[0].sessions.length, 1);
});

test("time window: several candidate sessions share the credit at lower confidence", () => {
  const a = attributeBookings(sessions, [{ id: "b3", time: T(30), engine: "synxis" }]);
  assert.equal(a.rows[0].method, "time-window");
  assert.equal(a.rows[0].sessions.length, 2, "A and B handed off within 45 min before");
  assert.equal(a.rows[0].confidence, 0.28);
  assert.equal(a.byClass.ai_agent_browser.bookings, 0.5);
  assert.equal(a.byClass.ai_agent_browser.highConfidence, 0);
});

test("bookings outside every window stay unattributed; engine mismatch excludes a session", () => {
  const a = attributeBookings(sessions, [
    { id: "b4", time: T(600) },
    { id: "b5", time: T(70), engine: "sevenrooms.com" },
  ]);
  assert.equal(a.byMethod.none, 2);
  assert.equal(a.byClass.unattributed.bookings, 2);
  assert.equal(a.attributed, 0);
});

test("parses engine CSV exports (quoted cells, aliases) and webhook NDJSON", () => {
  const csv = parseBookingsCsv('# export\nBooking ID,Created At,Engine,al_sid,Amount,Currency\nX1,2026-11-20T02:20:00Z,be.synxis.com,tokA,"1,200",SGD\n"X,2",2026-11-20 10:30:00+08:00,be.synxis.com,,300,SGD\nbad,not-a-date,,,,\n');
  assert.equal(csv.length, 2);
  assert.equal(csv[0].token, "tokA");
  assert.equal(csv[0].value, undefined, '"1,200" is not a plain number and is left out');
  assert.equal(csv[1].id, "X,2");
  assert.equal(csv[1].time, "2026-11-20T02:30:00.000Z");
  const nd = parseBookingsJson('{"reservation_id":"R1","created_at":"2026-11-20T02:20:00Z","total":180,"al_sid":"tokB"}\n{"reservation_id":"R2","created_at":1795140000}');
  assert.equal(nd[0].id, "R1");
  assert.equal(nd[0].value, 180);
  assert.equal(nd[1].time, "2026-11-20T02:00:00.000Z");
});
