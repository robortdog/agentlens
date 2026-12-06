import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeSchema } from "../src/checks/schema.js";
import { fixture } from "./helpers.js";

test("finds Hotel inside @graph with key fields", () => {
  const s = analyzeSchema(fixture("hotel-home.html"));
  assert.equal(s.jsonLdBlocks, 1);
  assert.ok(s.allTypes.includes("WebSite"));
  assert.ok(s.best);
  assert.deepEqual(s.best.type, ["Hotel", "LodgingBusiness"]);
  assert.equal(s.best.fields.address, true);
  assert.equal(s.best.fields.priceRange, true);
  assert.equal(s.best.fields.openingHours, false);
  assert.equal(s.best.fields.reserveAction, false);
  assert.equal(s.best.fields.acceptsReservations, null);
});

test("Restaurant with ReserveAction and acceptsReservations URL; tolerates trailing commas", () => {
  const s = analyzeSchema(fixture("restaurant-home.html"));
  assert.equal(s.parseErrors, 0);
  assert.equal(s.best?.name, "Odessa");
  assert.equal(s.best?.fields.reserveAction, true);
  assert.equal(s.best?.fields.openingHours, true);
  assert.equal(s.best?.fields.acceptsReservations, "https://www.odessa.example/reservations");
});

test("subtype CafeOrCoffeeShop counts as a venue; no JSON-LD → nothing", () => {
  assert.deepEqual(analyzeSchema(fixture("contact-only.html")).best?.type, ["CafeOrCoffeeShop"]);
  const none = analyzeSchema("<html><body>hi</body></html>");
  assert.equal(none.jsonLdBlocks, 0);
  assert.equal(none.best, null);
});

test("counts unparseable blocks", () => {
  const s = analyzeSchema('<script type="application/ld+json">{ not json </script>');
  assert.equal(s.parseErrors, 1);
});
