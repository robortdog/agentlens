/** Page heuristics: results / availability on screen, bot walls, and friction events. Pure functions over PageState. */

import { registrableDomain } from "../http.js";
import { isEngineHost } from "./safety.js";
import type { AvailabilitySummary, FrictionKind, JourneyRequest, PageState } from "./types.js";

const PRICE = /(?:SGD|S\$|USD|US\$|\$|€|£|¥|RM|THB|HKD)\s?\d[\d,]*(?:\.\d{2})?/gi;
const TIME_SLOT = /\b(?:[01]?\d|2[0-3])[:.][0-5]\d\s?(?:am|pm)?\b|\b(?:1[0-2]|[1-9])\s?(?:am|pm)\b/gi;
const HOTEL_RESULTS = /per night|\/ ?night|avg\.? ?\/ ?night|nightly|room (rate|type)s?|select (a )?room|rooms? available|best available rate|total for \d+ nights?|taxes and fees/i;
const RESTAURANT_RESULTS = /available times?|select a time|time slots?|choose a time|availability for|tables? available|no (tables|availability)|fully booked|join (the )?wait ?list|waitlist|next available/i;
const NO_AVAIL = /no (rooms?|availability|tables?|results)|sold out|fully booked|not available|unavailable|no times available|there is no availability/i;

export interface ResultsSignal {
  shown: boolean;
  requested: AvailabilitySummary["requested"];
  why: string;
}

/**
 * Does the page show live availability for the request? Requires booking-engine context (engine host, or a URL with
 * search parameters) so that marketing copy like "rooms from $450" on a homepage does not count.
 */
export function detectResults(state: PageState, req: JourneyRequest): ResultsSignal {
  const host = safeHost(state.url);
  const searchy = /[?&](arrive|arrival|checkin|check_in|start|date|adults?|guests?|party|covers|size|nights?|depart)=|\/(availability|search|rooms|rates|booking|reserve|reservations?)\b/i.test(state.url);
  const inEngine = isEngineHost(host) || state.frames.some((f) => isEngineHost(safeHost(f))) || searchy;
  if (!inEngine) return { shown: false, requested: "unknown", why: "not in a booking engine yet" };
  const text = state.text;
  const prices = text.match(PRICE)?.length ?? 0;
  const slots = text.match(TIME_SLOT)?.length ?? 0;
  const noAvail = NO_AVAIL.test(text);
  if (req.type === "hotel") {
    if (prices >= 2 && HOTEL_RESULTS.test(text)) return { shown: true, requested: "available", why: `${prices} prices with room/rate wording` };
    if (prices >= 1 && /\b\d+\+? room types?\b|select (a )?room/i.test(text) && HOTEL_RESULTS.test(text)) {
      return { shown: true, requested: "available", why: "room list with prices" };
    }
    if (noAvail && HOTEL_RESULTS.test(text)) return { shown: true, requested: "unavailable", why: "engine says no rooms for these dates" };
  } else {
    if (slots >= 2 && RESTAURANT_RESULTS.test(text)) {
      return { shown: true, requested: noAvail ? "unavailable" : "unknown", why: `${slots} time slots with availability wording` };
    }
    if (noAvail && RESTAURANT_RESULTS.test(text)) return { shown: true, requested: "unavailable", why: "engine says no tables" };
  }
  return { shown: false, requested: "unknown", why: "no availability on screen" };
}

/** Best-effort summary from page text, used when the agent did not report one (e.g. the guard stopped it). */
export function extractSummary(state: PageState, req: JourneyRequest, requested: AvailabilitySummary["requested"]): AvailabilitySummary {
  const prices = Array.from(new Set(state.text.match(PRICE) ?? []));
  if (req.type === "hotel") {
    const numeric = prices.map((p) => ({ p, n: Number(p.replace(/[^\d.]/g, "")) })).filter((x) => x.n > 20).sort((a, b) => a.n - b.n);
    return {
      requested,
      headline: numeric.length ? `${numeric.length} prices shown, from ${numeric[0].p}` : "results shown",
      options: numeric.slice(0, 12).map((x) => ({ label: "rate", price: x.p })),
      fromPrice: numeric[0]?.p,
    };
  }
  const slots = Array.from(new Set(state.text.match(TIME_SLOT) ?? []));
  return { requested, headline: slots.length ? `${slots.length} time slots shown` : "results shown", options: slots.slice(0, 16).map((s) => ({ label: s })) };
}

const BOT_WALL_FRAMES = /recaptcha|hcaptcha|challenges\.cloudflare\.com|captcha-delivery\.com|perimeterx|px-captcha|arkoselabs|funcaptcha|geo\.captcha/i;
const BOT_WALL_TEXT = /verify (that )?you are (a )?human|are you a robot|checking your browser|press (and|&) hold|unusual traffic|access denied|request unsuccessful\. incapsula|pardon our interruption|attention required|just a moment\.\.\./i;

export function detectBotWall(state: PageState): string | null {
  const f = state.frames.find((u) => BOT_WALL_FRAMES.test(u));
  if (f) return `captcha frame (${safeHost(f)})`;
  const m = state.text.slice(0, 2000).match(BOT_WALL_TEXT);
  if (m && state.elements.length < 15) return `bot wall: "${m[0]}"`;
  return null;
}

const COOKIE_TEXT = /cookie|consent|gdpr|privacy preferences/i;
const COOKIE_BTN = /^(accept|accept all|allow all|agree|i agree|got it|ok|okay|allow cookies|accept cookies|accept & close|continue)$/i;

export function detectCookieWall(state: PageState): string | null {
  if (!COOKIE_TEXT.test(state.text)) return null;
  const btn = state.elements.find((e) => (e.tag === "button" || e.role === "button" || e.tag === "a") && COOKIE_BTN.test(e.name.trim()));
  return btn ? `cookie / consent banner ("${btn.name.trim()}")` : null;
}

function paramValues(url: string, names: RegExp): string[] {
  try {
    const u = new URL(url);
    return Array.from(u.searchParams.entries())
      .filter(([k]) => names.test(k))
      .map(([, v]) => v);
  } catch {
    return [];
  }
}

/** Party size carried in the engine URL (adults=1 when the agent asked for 2 = lost on handover). */
export function partyInUrl(url: string): number | null {
  const v = paramValues(url, /^(adults?|numadults|guests?|party(size)?|covers|size|pax|people|persons?)$/i)[0];
  if (v === undefined) return null;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

/** First date carried in the engine URL, normalised to YYYY-MM-DD when possible. */
export function dateInUrl(url: string): string | null {
  const v = paramValues(url, /^(arrive|arrival|arrivaldate|checkin|check_in|check-in|start|startdate|from|date|fromdate|datein)$/i)[0];
  if (!v) return null;
  const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const us = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  return v;
}

export interface FrictionHit {
  kind: FrictionKind;
  detail: string;
}

/** Friction visible when moving from `prev` to `curr`. Each kind should be recorded once per journey by the caller. */
export function detectFriction(prev: PageState | null, curr: PageState, req: JourneyRequest, venueHost: string): FrictionHit[] {
  const hits: FrictionHit[] = [];
  const cookie = detectCookieWall(curr);
  if (cookie) hits.push({ kind: "popup_or_cookie_wall", detail: cookie });
  const wall = detectBotWall(curr);
  if (wall) hits.push({ kind: "captcha_or_bot_wall", detail: wall });
  if (prev && curr.tabs > prev.tabs) hits.push({ kind: "new_tab_handover", detail: `booking opened in a new tab (${safeHost(curr.url)})` });
  const venueDomain = registrableDomain(venueHost);
  const engineFrame = curr.frames.find((f) => isEngineHost(safeHost(f)));
  if (engineFrame && registrableDomain(safeHost(curr.url)) === venueDomain) {
    hits.push({ kind: "iframe_handover", detail: `booking widget runs in an iframe from ${safeHost(engineFrame)}` });
  }
  const party = partyInUrl(curr.url);
  if (party !== null && party !== req.party && prev && safeHost(prev.url) !== safeHost(curr.url)) {
    hits.push({ kind: "guest_count_reset", detail: `party size arrived as ${party} instead of ${req.party} after handover to ${safeHost(curr.url)}` });
  }
  const date = dateInUrl(curr.url);
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date !== req.date) {
    hits.push({ kind: "date_picker_misfire", detail: `engine URL carries ${date} instead of ${req.date}` });
  }
  if (curr.serverTextChars !== undefined && curr.serverTextChars < 200 && curr.text.length > 800 && isEngineHost(safeHost(curr.url))) {
    hits.push({ kind: "js_only_engine", detail: `engine page HTML has ${curr.serverTextChars} chars of text; everything renders with JavaScript` });
  }
  return hits;
}

export function safeHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
