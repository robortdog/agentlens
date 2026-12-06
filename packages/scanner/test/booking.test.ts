import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyBooking, pickReservationPage, scanPage } from "../src/checks/booking.js";
import { registrableDomain } from "../src/http.js";
import { fixture } from "./helpers.js";

const noRes = { url: null, fetched: false, status: null };

test("detects SynXis from a Book now link and carries agent notes", () => {
  const p = scanPage(fixture("hotel-home.html"), "https://www.grandmarina.example/");
  const b = classifyBooking([p], noRes);
  assert.equal(b.primary?.id, "synxis");
  assert.equal(b.kind, "hotel-engine");
  assert.equal(b.primary?.evidence[0].where, "link");
  assert.ok(b.agentNotes.length > 0);
  assert.equal(b.contact.phone, true);
});

test("detects SevenRooms from inline widget config and iframe on the reservation page", () => {
  const home = scanPage(fixture("restaurant-home.html"), "https://www.odessa.example/");
  assert.equal(home.engines[0]?.id, "sevenrooms");
  assert.equal(home.engines[0]?.evidence[0].where, "inline");
  assert.equal(pickReservationPage(home, "https://www.odessa.example/"), "https://www.odessa.example/reservations");
  const res = scanPage(fixture("restaurant-reservations.html"), "https://www.odessa.example/reservations");
  const b = classifyBooking([home, res], { url: "https://www.odessa.example/reservations", fetched: true, status: 200 });
  assert.equal(b.primary?.id, "sevenrooms");
  assert.ok(b.primary?.evidence.some((e) => e.where === "iframe"));
});

test("prefers a third-party engine over the own engine, but records both", () => {
  const p = scanPage(fixture("own-engine-home.html"), "https://www.heritagehotel.com.sg/");
  assert.deepEqual(p.ownEngineUrls, ["https://secure.heritagehotel.com.sg/booking/step1?lang=en"]);
  const b = classifyBooking([p], noRes);
  assert.deepEqual(b.engines.map((e) => e.id).sort(), ["own", "tablecheck"]);
  assert.equal(b.primary?.id, "tablecheck");
});

test("own engine alone is classified as own-engine", () => {
  const html = '<a href="https://secure.fullerton.example/en/booking">Book your stay</a>';
  const b = classifyBooking([scanPage(html, "https://www.fullerton.example/")], noRes);
  assert.equal(b.kind, "own-engine");
});

test("detects Chope from script src and data-href", () => {
  const b = classifyBooking([scanPage(fixture("chope-widget.html"), "https://seafood.example/")], noRes);
  assert.equal(b.primary?.id, "chope");
  assert.ok(b.primary!.evidence.length >= 2);
});

test("phone-only venue is contact-only; empty page is none", () => {
  assert.equal(classifyBooking([scanPage(fixture("contact-only.html"), "https://kopi.example/")], noRes).kind, "contact-only");
  assert.equal(classifyBooking([scanPage("<p>hello</p>", "https://x.example/")], noRes).kind, "none");
});

test("registrable domain handles .com.sg", () => {
  assert.equal(registrableDomain("secure.heritagehotel.com.sg"), "heritagehotel.com.sg");
  assert.equal(registrableDomain("www.raffles.com"), "raffles.com");
  assert.equal(registrableDomain("comodempsey.sg"), "comodempsey.sg");
});

test("white-labelled SynXis in a hotel-picker <select> is detected as SynXis, with an own-domain engine", () => {
  const html = `<form><select>
    <option value="" selected disabled>Select Hotel</option>
    <option value="https://secure.grandmarina.example?Hotel=27212&Chain=10237&template=rX&start=availresults">Grand Marina</option>
  </select><button>Book now</button></form>`;
  const b = classifyBooking([scanPage(html, "https://www.grandmarina.example/")], noRes);
  assert.equal(b.primary?.id, "synxis");
  assert.equal(b.primary?.evidence[0].where, "form");
  assert.ok(b.engines.some((e) => e.id === "own"));
});

test("hotel venue prefers its own room engine over a restaurant platform link", () => {
  const html = `<a href="https://www.sevenrooms.com/reservations/hotel-grill">Reserve a table</a>
    <a href="https://permalink.grandhotel.example/booking/search?hotelCodes=a1">Book your stay</a>
    <iframe data-litespeed-src="https://book.bistrochat.com/grill" src="about:blank"></iframe>`;
  const p = scanPage(html, "https://www.grandhotel.example/");
  assert.equal(classifyBooking([p], noRes, "hotel").primary?.id, "own");
  assert.equal(classifyBooking([p], noRes, "restaurant").primary?.kind, "restaurant-platform");
  assert.ok(p.engines.some((e) => e.id === "bistrochat" && e.evidence[0].where === "iframe"));
});

test("SynXis IDs in server-rendered page data are detected", () => {
  const html = `<div data-props="{&quot;synXisId&quot;: &quot;26LOT6&quot;}"></div>`;
  assert.equal(scanPage(html, "https://h.example/").engines[0]?.id, "synxis");
});

test("food-ordering links on a reservation platform host are not reservations", () => {
  const html = '<a href="https://www.restaurants.sg/modules/online_ordering/dist/home/0?restaurant=X">Order</a>';
  assert.equal(scanPage(html, "https://r.example/").engines.length, 0);
});
