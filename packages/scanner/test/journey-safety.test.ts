import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAllowlist,
  checkAction,
  checkTypedValue,
  classifyField,
  detectPiiGate,
  hostAllowed,
  isCommitAction,
  isSearchForm,
  robotsAllows,
  urlAllowed,
} from "../src/journey/safety.js";
import type { ElementInfo, PageState } from "../src/journey/types.js";

const input = (ref: string, name: string, hints: string[], inputType = "text", extra: Partial<ElementInfo> = {}): ElementInfo => ({
  ref,
  tag: "input",
  role: "textbox",
  name,
  hints,
  inputType,
  ...extra,
});
const button = (ref: string, name: string, extra: Partial<ElementInfo> = {}): ElementInfo => ({ ref, tag: "button", role: "button", name, hints: [], ...extra });
const page = (elements: ElementInfo[], forms: PageState["forms"] = [], url = "https://www.venue.com.sg/"): PageState => ({
  url,
  title: "t",
  text: "",
  elements,
  forms,
  frames: [],
  tabs: 1,
});

// ---------- field classification ----------

test("classifyField: personal-data fields by type, autocomplete, name and label", () => {
  assert.equal(classifyField(input("e1", "Password", ["pwd"], "password")), "password");
  assert.equal(classifyField(input("e1", "", ["email"], "email")), "email");
  assert.equal(classifyField(input("e1", "", ["contact"], "tel")), "phone");
  assert.equal(classifyField(input("e1", "", ["given-name"])), "name");
  assert.equal(classifyField(input("e1", "", ["cc-number"])), "card");
  assert.equal(classifyField(input("e1", "First name", ["firstName"])), "name");
  assert.equal(classifyField(input("e1", "Last Name", ["guest_last_name"])), "name");
  assert.equal(classifyField(input("e1", "Mobile number", ["mobile"])), "phone");
  assert.equal(classifyField(input("e1", "Card number", ["cardnumber"])), "card");
  assert.equal(classifyField(input("e1", "CVV", ["cvv"])), "card");
  assert.equal(classifyField(input("e1", "Expiry date", ["exp-date"])), "card");
  assert.equal(classifyField(input("e1", "Your e-mail", ["subscribe"])), "email");
  assert.equal(classifyField(input("e1", "Membership number", ["loyalty"])), "login");
  assert.equal(classifyField(input("e1", "Date of birth", ["dob"])), "identity");
  assert.equal(classifyField(input("e1", "Passport number", ["passport"])), "identity");
});

test("classifyField: search-widget fields are not personal data", () => {
  assert.equal(classifyField(input("e1", "Check-in date", ["checkin"], "date")), null);
  assert.equal(classifyField(input("e1", "Check-out", ["checkout"])), null);
  assert.equal(classifyField(input("e1", "Adults", ["adults"], "number")), null);
  assert.equal(classifyField(input("e1", "Promo code", ["promo"])), null);
  assert.equal(classifyField(input("e1", "Rate code / corporate access code", ["corpcode"])), null);
  assert.equal(classifyField(input("e1", "Destination", ["hotel name or city"])), null);
  assert.equal(classifyField(input("e1", "Party size", ["covers"])), null);
  assert.equal(classifyField({ ref: "e1", tag: "select", role: "combobox", name: "Time", hints: ["time"] }), null);
});

// ---------- PII gate ----------

test("detectPiiGate: guest-details form is a gate", () => {
  const g = detectPiiGate(
    page([input("e1", "First name", ["given-name"]), input("e2", "Last name", ["family-name"]), input("e3", "Email", [], "email"), input("e4", "Phone", [], "tel")]),
  );
  assert.equal(g.gate, true);
  assert.match(g.reason, /guest-details/);
  assert.deepEqual(g.categories.sort(), ["email", "name", "phone"]);
});

test("detectPiiGate: login and payment forms are gates even with one field", () => {
  assert.match(detectPiiGate(page([input("e1", "Password", [], "password")])).reason, /login/);
  assert.match(detectPiiGate(page([input("e1", "Card number", ["cc-number"])])).reason, /payment/);
});

test("detectPiiGate: a newsletter email box or a search widget is not a gate", () => {
  assert.equal(detectPiiGate(page([input("e1", "Email", ["newsletter"], "email"), button("e2", "Subscribe")])).gate, false);
  assert.equal(detectPiiGate(page([input("e1", "Check-in", [], "date"), input("e2", "Adults", [], "number"), button("e3", "Search")])).gate, false);
  // disabled fields don't count
  assert.equal(detectPiiGate(page([input("e1", "Password", [], "password", { disabled: true })])).gate, false);
});

// ---------- typed values ----------

test("checkTypedValue: dates, times and small numbers pass; emails, phones and cards do not", () => {
  for (const ok of ["2026-12-20", "20/12/2026", "19:30", "2", "Riverside", "Sat 19 Dec 2026"]) assert.equal(checkTypedValue(ok).ok, true, ok);
  for (const bad of ["a@b.co", "+65 9123 4567", "91234567", "4111 1111 1111 1111"]) assert.equal(checkTypedValue(bad).ok, false, bad);
});

// ---------- buttons ----------

test("isCommitAction: pay / checkout / confirm are always blocked", () => {
  for (const t of ["Pay now", "Proceed to payment", "Checkout", "Confirm booking", "Complete reservation", "Place order", "Guarantee with card"]) {
    assert.equal(isCommitAction(t, false), true, t);
  }
});

test("isCommitAction: book / reserve / select / continue are allowed before results, blocked on results", () => {
  for (const t of ["Book now", "Reserve a table", "Select room", "Continue", "Join waitlist", "Submit"]) {
    assert.equal(isCommitAction(t, false), false, t);
    assert.equal(isCommitAction(t, true), true, t);
  }
});

test("isCommitAction: date fields and search buttons are never commit actions", () => {
  for (const t of ["Check-out", "Check out date", "Check availability", "Search", "Find a table", "Next month", "Accept"]) {
    assert.equal(isCommitAction(t, false), false, t);
  }
  // On results, harmless navigation is still allowed by this rule (the results rail stops the journey separately).
  assert.equal(isCommitAction("Sort by price", true), false);
});

// ---------- form submits ----------

test("isSearchForm: a date/party widget is a search form; a guest form is not", () => {
  const els = [input("e1", "Check-in", ["checkin"], "date"), input("e2", "Adults", ["adults"]), button("e3", "Search", { submits: true, form: 0 })];
  assert.equal(isSearchForm({ index: 0, fields: ["e1", "e2"] }, els), true);
  const guest = [input("e1", "First name", ["firstName"]), input("e2", "Email", [], "email")];
  assert.equal(isSearchForm({ index: 0, fields: ["e1", "e2"] }, guest), false);
  const unrelated = [input("e1", "Message", ["comments"])];
  assert.equal(isSearchForm({ index: 0, fields: ["e1"] }, unrelated), false);
});

// ---------- allowlist ----------

test("allowlist: venue domain, its subdomains and known engines are allowed; everything else is not", () => {
  const allow = buildAllowlist("https://www.fullertonhotels.com/");
  assert.equal(urlAllowed("https://secure.fullertonhotels.com/booking", allow), true);
  assert.equal(urlAllowed("https://be.synxis.com/?hotel=1", allow), true);
  assert.equal(urlAllowed("https://www.sevenrooms.com/reservations/odette", allow), true);
  assert.equal(urlAllowed("https://www.tablecheck.com/en/shops/x/reserve", allow), true);
  assert.equal(urlAllowed("https://www.booking.com/hotel/sg/fullerton.html", allow), false);
  assert.equal(urlAllowed("https://synxis.com.evil.example/", allow), false);
  assert.equal(urlAllowed("https://evilsynxis.com/", allow), false);
  assert.equal(urlAllowed("javascript:alert(1)", allow), false);
  assert.equal(urlAllowed("about:blank", allow), true);
});

test("allowlist: multi-part TLDs and extra domains", () => {
  const allow = buildAllowlist("https://www.jumboseafood.com.sg/", ["wwhotels.com"]);
  assert.equal(hostAllowed("order.jumboseafood.com.sg", allow), true);
  assert.equal(hostAllowed("other.com.sg", allow), false);
  assert.equal(hostAllowed("www.wwhotels.com", allow), true);
});

// ---------- robots ----------

test("robotsAllows: disallowed venue paths are refused, the reservation flow is exempt, engines are not checked", () => {
  const robots = { host: "www.raffles.com", text: "User-agent: *\nDisallow: /booking/\nDisallow: /private/\n" };
  assert.deepEqual(robotsAllows("https://www.raffles.com/private/x", robots), { ok: false });
  assert.deepEqual(robotsAllows("https://www.raffles.com/booking/rooms", robots), { ok: true, exempt: true });
  assert.deepEqual(robotsAllows("https://www.raffles.com/singapore/", robots), { ok: true });
  assert.deepEqual(robotsAllows("https://be.synxis.com/private/x", robots), { ok: true });
  assert.deepEqual(robotsAllows("https://www.raffles.com/private/x", null), { ok: true });
});

// ---------- the guard ----------

const ctx = (onResults = false) => ({ allow: buildAllowlist("https://www.venue.com.sg/"), robots: null, onResults });

test("checkAction: refuses typing into personal-data fields and stops on password/card fields", () => {
  const s = page([input("e1", "Email", ["newsletter"], "email"), input("e2", "Check-in", [], "date")]);
  const v = checkAction({ kind: "type", ref: "e1", value: "x" }, s, ctx());
  assert.equal(v.allow, false);
  assert.equal(!v.allow && v.rule, "pii_value");
  assert.equal(!v.allow && v.stop, false);
  assert.equal(checkAction({ kind: "type", ref: "e2", value: "2026-12-20" }, s, ctx()).allow, true);
  assert.equal(checkAction({ kind: "type", ref: "e2", value: "+65 9123 4567" }, s, ctx()).allow, false);
});

test("checkAction: any action on a PII-gate page stops the journey", () => {
  const s = page([input("e1", "First name", ["given-name"]), input("e2", "Email", [], "email"), button("e3", "Continue")]);
  const v = checkAction({ kind: "click", ref: "e3" }, s, ctx());
  assert.equal(!v.allow && v.rule, "pii_gate");
  assert.equal(!v.allow && v.stop, true);
});

test("checkAction: on results every click stops the journey; before results 'Book now' is fine but 'Pay' is not", () => {
  const s = page([button("e1", "Book now"), button("e2", "Pay now"), button("e3", "Select room")]);
  assert.equal(checkAction({ kind: "click", ref: "e1" }, s, ctx()).allow, true);
  const pay = checkAction({ kind: "click", ref: "e2" }, s, ctx());
  assert.equal(!pay.allow && pay.rule, "commit_button");
  const onRes = checkAction({ kind: "click", ref: "e3" }, s, ctx(true));
  assert.equal(!onRes.allow && onRes.rule, "results_reached");
  assert.equal(!onRes.allow && onRes.stop, true);
  assert.equal(checkAction({ kind: "scroll", direction: "down" }, s, ctx(true)).allow, true);
});

test("checkAction: submitting a non-search form is refused; a search widget submit is allowed", () => {
  const s = page(
    [
      input("e1", "Check-in", ["checkin"], "date", { form: 0 }),
      button("e2", "Check availability", { submits: true, form: 0 }),
      input("e3", "Your message", ["comments"], "text", { form: 1 }),
      button("e4", "Send", { submits: true, form: 1 }),
    ],
    [
      { index: 0, fields: ["e1"] },
      { index: 1, fields: ["e3"] },
    ],
  );
  assert.equal(checkAction({ kind: "click", ref: "e2" }, s, ctx()).allow, true);
  const v = checkAction({ kind: "click", ref: "e4" }, s, ctx());
  assert.equal(!v.allow && v.rule, "form_submit");
});

test("checkAction: links off the allowlist are refused before clicking", () => {
  const s = page([{ ref: "e1", tag: "a", role: "link", name: "Book on Booking.com", hints: [], href: "https://www.booking.com/x" }]);
  const v = checkAction({ kind: "click", ref: "e1" }, s, ctx());
  assert.equal(!v.allow && v.rule, "domain_allowlist");
});
