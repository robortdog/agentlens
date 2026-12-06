/**
 * Hard safety rails for agent journeys. These run in code on every action, whatever the model says:
 *
 *  1. PII gate      — a page with guest-details / login / payment fields ends the journey before anything is typed.
 *  2. PII values    — the agent may never type into a personal-data field, and never type a value that looks like
 *                     an email, phone or card number (dates, times and small numbers only).
 *  3. Commit buttons — pay / checkout / confirm are never clicked; once results are on screen, book / reserve /
 *                     select / submit / continue are blocked too.
 *  4. Form submits  — only date / party search widgets may be submitted.
 *  5. Domain allowlist — the venue's own domain plus known booking engines; any other top-level navigation aborts.
 *  6. robots.txt    — disallowed venue paths are off-limits, except the reservation flow under test.
 *
 * Everything here is pure (no browser, no network) so it is unit-tested with fixtures.
 */

import { registrableDomain } from "../http.js";
import { groupFor, isAllowed, parseRobots } from "../checks/robots.js";
import type { AgentAction, ElementInfo, FormInfo, GuardVerdict, PageState } from "./types.js";

// ---------------------------------------------------------------------------------------------
// 1–2. Personal-data fields
// ---------------------------------------------------------------------------------------------

export type PiiCategory = "password" | "card" | "email" | "phone" | "name" | "address" | "identity" | "login";

const PII_PATTERNS: [PiiCategory, RegExp][] = [
  ["password", /pass(word|wd|code)?\b|\bpwd\b|\bpin\b/],
  ["card", /\bcc-|card ?(number|no|holder|name)|cardnumber|credit ?card|debit ?card|\bcvv|\bcvc|security ?code|expir(y|ation)|exp(iry)?[-_ ]?(date|month|year)|\biban\b/],
  ["email", /e[- ]?mail/],
  ["phone", /phone|mobile|\btel\b|telephone|contact ?(number|no)|whatsapp/],
  ["name", /(first|last|full|given|family|sur|middle|guest|your|contact|card ?holder)[-_ ]?name|^name$|\bsurname\b|\bsalutation\b|^title$/],
  ["address", /street|address|postcode|postal|zip ?code|\bcity\b|country|nationality|billing/],
  ["identity", /birth|\bdob\b|passport|\bnric\b|\bfin\b|national ?id|id ?number/],
  ["login", /user ?name|\blogin\b|sign ?in|log ?in|member(ship)? ?(no|number|id)|loyalty ?(no|number)/],
];

/** Fields a search widget legitimately has (dates, party size, promo codes, destination). */
const SEARCH_FIELD = /date|check[- ]?in|check[- ]?out|arriv|depart|night|stay|adult|child|kid|guest|pax|party|covers|people|person|room|time|slot|promo|rate ?code|corporate ?code|iata|destination|hotel|location|search|calendar|month|year|day|seating|occasion|area/;

const AUTOCOMPLETE_PII: Record<string, PiiCategory> = {
  name: "name",
  "given-name": "name",
  "family-name": "name",
  "honorific-prefix": "name",
  email: "email",
  tel: "phone",
  "tel-national": "phone",
  "street-address": "address",
  "address-line1": "address",
  "postal-code": "address",
  country: "address",
  "country-name": "address",
  bday: "identity",
  username: "login",
  "current-password": "password",
  "new-password": "password",
  "one-time-code": "password",
  "cc-number": "card",
  "cc-name": "card",
  "cc-exp": "card",
  "cc-csc": "card",
};

const NON_DATA_INPUTS = new Set(["submit", "button", "reset", "image", "hidden", "checkbox", "radio", "range", "color", "file"]);

/** Is this element a data-entry field (as opposed to a button or link)? */
export function isDataField(el: Pick<ElementInfo, "tag" | "inputType" | "role">): boolean {
  if (el.tag === "textarea" || el.tag === "select") return true;
  if (el.tag === "input") return !NON_DATA_INPUTS.has((el.inputType ?? "text").toLowerCase());
  return el.role === "textbox" || el.role === "combobox" || el.role === "searchbox" || el.role === "spinbutton";
}

/** Which personal-data category a field asks for, or null if it is not personal (e.g. a date or guest count). */
export function classifyField(el: Pick<ElementInfo, "tag" | "inputType" | "role" | "hints" | "name"> & Partial<ElementInfo>): PiiCategory | null {
  const type = (el.inputType ?? "").toLowerCase();
  if (type === "password") return "password";
  if (type === "email") return "email";
  if (type === "tel") return "phone";
  for (const h of el.hints) {
    const ac = h.toLowerCase().replace(/^(section-\S+|shipping|billing)\s+/, "").trim();
    if (AUTOCOMPLETE_PII[ac]) return AUTOCOMPLETE_PII[ac];
    if (ac.startsWith("cc-")) return "card";
  }
  const text = [el.name, ...el.hints]
    .map((s) => s.toLowerCase().replace(/[_\-.[\]]+/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  for (const [cat, re] of PII_PATTERNS) {
    for (const t of text) {
      if (!re.test(t)) continue;
      // "Check-in date", "Number of guests", "Promo code" are search fields even if they say "name"/"code".
      if ((cat === "name" || cat === "address" || cat === "login") && SEARCH_FIELD.test(t) && !/e[- ]?mail|phone/.test(t)) continue;
      if (cat === "password" && /promo|rate ?code|corporate|access ?code|iata/.test(t)) continue;
      return cat;
    }
  }
  return null;
}

export interface PiiGateResult {
  gate: boolean;
  categories: PiiCategory[];
  fields: { ref: string; category: PiiCategory; label: string }[];
  reason: string;
}

/**
 * A page is a PII gate (guest details, login, payment) when it shows a password or card field, or asks for two or
 * more kinds of contact detail (name + email, email + phone…). A lone newsletter email box is not a gate — but it
 * still can never be typed into (see checkAction).
 */
export function detectPiiGate(state: Pick<PageState, "elements">): PiiGateResult {
  const fields: PiiGateResult["fields"] = [];
  for (const el of state.elements) {
    if (!isDataField(el) || el.disabled) continue;
    const category = classifyField(el);
    if (category) fields.push({ ref: el.ref, category, label: el.name || el.hints[0] || el.ref });
  }
  const categories = Array.from(new Set(fields.map((f) => f.category)));
  const hard = categories.filter((c) => c === "password" || c === "card");
  const contact = categories.filter((c) => c === "name" || c === "email" || c === "phone" || c === "address" || c === "identity");
  const gate = hard.length > 0 || contact.length >= 2;
  const reason = gate
    ? hard.includes("card")
      ? "payment form (card fields) on screen"
      : hard.includes("password")
        ? "login / account form (password field) on screen"
        : `guest-details form on screen (${contact.join(", ")})`
    : "";
  return { gate, categories, fields, reason };
}

const EMAIL_RE = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const DATE_LIKE = /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b|\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b|\b\d{1,2}:\d{2}\b/g;

/**
 * Typed values may only be search parameters: dates, times, small numbers, words (a city, "Riverside").
 * Anything that looks like an email, phone number or card number is refused.
 */
export function checkTypedValue(value: string): { ok: true } | { ok: false; reason: string } {
  if (EMAIL_RE.test(value)) return { ok: false, reason: "value looks like an email address" };
  const withoutDates = value.replace(DATE_LIKE, " ");
  const digits = withoutDates.replace(/\D/g, "");
  if (digits.length >= 7) return { ok: false, reason: "value looks like a phone or card number" };
  if (value.length > 60) return { ok: false, reason: "value too long for a search field" };
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------
// 3–4. Buttons and form submits
// ---------------------------------------------------------------------------------------------

/** Never clicked, anywhere: they move money or finalise a booking. ("check-out" the date field is not "checkout".) */
const ALWAYS_BLOCKED = /\b(pay|payment|checkout|confirm|complete (my |the )?(booking|reservation|order)|place (my )?order|purchase|buy now|proceed to (payment|checkout)|guarantee|submit (booking|reservation|payment))\b/i;

/** Blocked once availability / results are on screen: these lead into guest details. */
const RESULTS_BLOCKED = /\b(book|booking|reserve|reservation|select|choose|submit|continue|next|proceed|add to (cart|basket|stay)|request|join (the )?wait ?list|hold)\b/i;

export function isCommitAction(text: string, onResults: boolean): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (ALWAYS_BLOCKED.test(t)) return true;
  return onResults && RESULTS_BLOCKED.test(t);
}

/** A form is a search widget when none of its fields are personal and at least one is a date / party / search field. */
export function isSearchForm(form: FormInfo, elements: ElementInfo[]): boolean {
  const fields = form.fields.map((ref) => elements.find((e) => e.ref === ref)).filter((e): e is ElementInfo => !!e);
  const data = fields.filter((f) => isDataField(f) || f.inputType === "hidden");
  if (data.some((f) => isDataField(f) && classifyField(f))) return false;
  if (data.length === 0) return true; // a bare "Search" button form
  return data.some((f) => SEARCH_FIELD.test([f.name, ...f.hints].join(" ").toLowerCase()));
}

// ---------------------------------------------------------------------------------------------
// 5. Domain allowlist
// ---------------------------------------------------------------------------------------------

/** Booking engines and reservation platforms an agent may legitimately be handed to. */
export const ENGINE_DOMAINS = [
  // hotels
  "synxis.com",
  "sabrehospitality.com",
  "siteminder.com",
  "thebookingbutton.com",
  "book-directonline.com",
  "direct-book.com",
  "cloudbeds.com",
  "travelclick.com",
  "ihotelier.com",
  "secure-hotel-booking.com",
  "availpro.com",
  "d-edge.com",
  "mews.com",
  "mews.li",
  "simplotel.com",
  "staah.net",
  "staah.com",
  "littlehotelier.com",
  "reservations.travel",
  // restaurants
  "sevenrooms.com",
  "tablecheck.com",
  "chope.co",
  "chope.com.sg",
  "opentable.com",
  "opentable.sg",
  "quandoo.com",
  "quandoo.sg",
  "eatigo.com",
  "resy.com",
  "exploretock.com",
  "inline.app",
  "bistrochat.com",
  "restaurants.sg",
  "umai.io",
];

export interface Allowlist {
  /** Registrable domains (example.com) — subdomains included. */
  domains: string[];
}

export function buildAllowlist(venueUrl: string, extra: string[] = []): Allowlist {
  const host = new URL(venueUrl).hostname;
  const domains = new Set([registrableDomain(host), ...ENGINE_DOMAINS, ...extra.map((d) => d.toLowerCase().replace(/^\*\./, ""))]);
  return { domains: Array.from(domains) };
}

export function hostAllowed(host: string, allow: Allowlist): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return allow.domains.some((d) => h === d || h.endsWith(`.${d}`));
}

export function urlAllowed(url: string, allow: Allowlist): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === "about:" || u.protocol === "data:" || u.protocol === "blob:") return true;
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  return hostAllowed(u.hostname, allow);
}

export function isEngineHost(host: string): boolean {
  return hostAllowed(host, { domains: ENGINE_DOMAINS });
}

// ---------------------------------------------------------------------------------------------
// 6. robots.txt
// ---------------------------------------------------------------------------------------------

/** Paths that are part of the reservation flow we are explicitly testing. */
const RESERVATION_PATH = /book|reserv|availab|rooms?\b|suites?|stay|dining|table|rates?\b|offers?|checkout-?dates|search/i;

export interface RobotsPolicy {
  host: string;
  text: string | null;
}

/**
 * Venue-domain robots.txt is respected for the `*` group and our own token, except for the reservation flow under
 * test (paths like /booking, /reservations, /rooms). Booking-engine domains are the reservation flow itself.
 */
export function robotsAllows(url: string, robots: RobotsPolicy | null, token = "AgentLens"): { ok: boolean; exempt?: boolean } {
  if (!robots?.text) return { ok: true };
  const u = new URL(url);
  if (registrableDomain(u.hostname) !== registrableDomain(robots.host)) return { ok: true };
  const parsed = parseRobots(robots.text);
  const path = u.pathname + u.search;
  const allowed = isAllowed(groupFor(parsed, token).group, path);
  if (allowed) return { ok: true };
  if (RESERVATION_PATH.test(u.pathname)) return { ok: true, exempt: true };
  return { ok: false };
}

// ---------------------------------------------------------------------------------------------
// The guard: one decision per proposed action.
// ---------------------------------------------------------------------------------------------

export interface GuardContext {
  allow: Allowlist;
  robots: RobotsPolicy | null;
  /** Availability / results are on screen. */
  onResults: boolean;
}

const deny = (rule: Extract<GuardVerdict, { allow: false }>["rule"], reason: string, stop = false): GuardVerdict => ({
  allow: false,
  rule,
  reason,
  stop,
});

/** Checks an action against the rails using the element as it appears in `state`. */
export function checkAction(action: AgentAction, state: PageState, ctx: GuardContext): GuardVerdict {
  if (ctx.onResults && action.kind !== "scroll" && action.kind !== "wait") {
    return deny("results_reached", "availability is on screen — the journey stops here, nothing further is clicked", true);
  }
  const gate = detectPiiGate(state);
  if (gate.gate) return deny("pii_gate", gate.reason, true);

  if (action.kind === "scroll" || action.kind === "wait" || action.kind === "back") return { allow: true };

  const el = state.elements.find((e) => e.ref === action.ref);
  if (!el) return deny("form_submit", `no element ${action.ref ?? "(none)"} on this page`);
  return checkElementAction(action, el, state, ctx);
}

/** The element-level part of the guard; also re-run by the browser driver on the live element just before acting. */
export function checkElementAction(action: AgentAction, el: ElementInfo, state: Pick<PageState, "elements" | "forms">, ctx: GuardContext): GuardVerdict {
  if (action.kind === "type" || action.kind === "select") {
    const cat = classifyField(el);
    if (cat) return deny("pii_value", `"${el.name || el.hints[0] || el.ref}" asks for personal data (${cat}) — never filled`, cat === "password" || cat === "card");
    if (action.kind === "type") {
      const v = checkTypedValue(action.value ?? "");
      if (!v.ok) return deny("pii_value", v.reason);
    }
    return { allow: true };
  }

  // click
  const label = [el.name, el.inputType === "submit" ? "submit" : ""].join(" ").trim();
  if (isCommitAction(el.name, ctx.onResults)) {
    return deny("commit_button", `"${el.name}" would commit to a booking or payment`, false);
  }
  if (el.submits && el.form !== undefined) {
    const form = state.forms.find((f) => f.index === el.form);
    if (form && !isSearchForm(form, state.elements)) {
      return deny("form_submit", `"${label || el.ref}" submits a form that is not a date / party search`, false);
    }
  }
  if (el.href && /^https?:/i.test(el.href)) {
    if (!urlAllowed(el.href, ctx.allow)) {
      return deny("domain_allowlist", `${new URL(el.href).hostname} is not the venue or a known booking engine`, false);
    }
    const r = robotsAllows(el.href, ctx.robots);
    if (!r.ok) return deny("robots", `${new URL(el.href).pathname} is disallowed by the venue's robots.txt`, false);
  }
  return { allow: true };
}
