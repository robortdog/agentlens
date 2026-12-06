import * as cheerio from "cheerio";
import type { BookingResult, EngineKind, EngineMatch, VenueType } from "../types.js";
import { registrableDomain } from "../http.js";

export interface EngineSignature {
  id: string;
  name: string;
  kind: EngineKind;
  /** Matched against hostnames of links / iframes / scripts / form actions. */
  hosts: RegExp[];
  /** Matched against the full URL (white-labelled engines on the venue's own domain). */
  urlPatterns?: RegExp[];
  /** Matched against inline script text (widgets that load from a CDN). */
  inline?: RegExp[];
  /** URLs on the engine host that are not reservations (e.g. food ordering). */
  exclude?: RegExp[];
  /** Matched against the raw HTML (engine IDs in server-rendered page data). */
  raw?: RegExp[];
  /** What we observed when AI agents used this engine (from our research). */
  agentNotes?: string[];
}

export const ENGINE_SIGNATURES: EngineSignature[] = [
  // ---------- hotel booking engines ----------
  {
    id: "synxis",
    name: "SynXis (Sabre)",
    kind: "hotel-engine",
    hosts: [/(^|\.)synxis\.com$/, /(^|\.)sabrehospitality\.com$/],
    // White-label SynXis keeps its tell-tale query string: ?Hotel=123&Chain=456 (or /rez.aspx).
    urlPatterns: [/[?&]hotel=\d+.*[?&]chain=\d+|[?&]chain=\d+.*[?&]hotel=\d+/i, /\/rez\.aspx/i],
    inline: [/be\.synxis\.com/],
    raw: [/synXis(Id|HotelId|ChainId|HotelCode)\b/],
    agentNotes: [
      "Perplexity Computer reached live room rates on a SynXis engine in ~42s (Capella, Dec 2026).",
      "Observed friction: adult count reset from 2 to 1 on handover from the hotel site to the engine.",
    ],
  },
  {
    id: "siteminder",
    name: "SiteMinder",
    kind: "hotel-engine",
    hosts: [/(^|\.)siteminder\.com$/, /(^|\.)thebookingbutton\.com(\.au)?$/, /(^|\.)book-directonline\.com$/, /(^|\.)direct-book\.com$/],
  },
  {
    id: "cloudbeds",
    name: "Cloudbeds",
    kind: "hotel-engine",
    hosts: [/(^|\.)cloudbeds\.com$/],
  },
  {
    id: "travelclick",
    name: "TravelClick / iHotelier (Amadeus)",
    kind: "hotel-engine",
    hosts: [/(^|\.)travelclick\.com$/, /(^|\.)ihotelier\.com$/],
  },
  {
    id: "dedge",
    name: "D-EDGE",
    kind: "hotel-engine",
    hosts: [/(^|\.)secure-hotel-booking\.com$/, /(^|\.)availpro\.com$/, /(^|\.)d-edge\.com$/],
  },
  {
    id: "mews",
    name: "Mews",
    kind: "hotel-engine",
    hosts: [/(^|\.)mews\.(com|li)$/],
  },
  {
    id: "simplotel",
    name: "Simplotel",
    kind: "hotel-engine",
    hosts: [/(^|\.)simplotel\.com$/],
  },
  {
    id: "staah",
    name: "STAAH",
    kind: "hotel-engine",
    hosts: [/(^|\.)staah\.net$/, /(^|\.)staah\.com$/],
  },
  {
    id: "littlehotelier",
    name: "Little Hotelier",
    kind: "hotel-engine",
    hosts: [/(^|\.)littlehotelier\.com$/],
  },
  // ---------- restaurant reservation platforms ----------
  {
    id: "sevenrooms",
    name: "SevenRooms",
    kind: "restaurant-platform",
    hosts: [/(^|\.)sevenrooms\.com$/],
    inline: [/sevenrooms/i],
    agentNotes: [
      "Gemini Task mode read live SevenRooms availability and offered alternative lunch slots + waitlist (Odette, Dec 2026).",
    ],
  },
  {
    id: "tablecheck",
    name: "TableCheck",
    kind: "restaurant-platform",
    hosts: [/(^|\.)tablecheck\.com$/],
    agentNotes: [
      "Perplexity Computer reached live TableCheck availability in ~43s with no login or captcha (JUMBO Seafood, Dec 2026).",
    ],
  },
  {
    id: "chope",
    name: "Chope",
    kind: "restaurant-platform",
    hosts: [/(^|\.)chope\.co$/, /(^|\.)chope\.com\.sg$/],
    inline: [/chope\.co\//i],
  },
  {
    id: "opentable",
    name: "OpenTable",
    kind: "restaurant-platform",
    hosts: [/(^|\.)opentable\.(com|sg|co\.uk|com\.au|jp)$/],
    inline: [/opentable\.com\/widget/i],
  },
  {
    id: "quandoo",
    name: "Quandoo",
    kind: "restaurant-platform",
    hosts: [/(^|\.)quandoo\.[a-z.]+$/],
  },
  {
    id: "eatigo",
    name: "Eatigo",
    kind: "restaurant-platform",
    hosts: [/(^|\.)eatigo\.com$/],
  },
  {
    id: "resy",
    name: "Resy",
    kind: "restaurant-platform",
    hosts: [/(^|\.)resy\.com$/],
    inline: [/widgets\.resy\.com/i],
  },
  {
    id: "tock",
    name: "Tock",
    kind: "restaurant-platform",
    hosts: [/(^|\.)exploretock\.com$/],
  },
  {
    id: "inline",
    name: "inline",
    kind: "restaurant-platform",
    hosts: [/(^|\.)inline\.app$/],
  },
  {
    id: "bistrochat",
    name: "BistroChat",
    kind: "restaurant-platform",
    hosts: [/(^|\.)bistrochat\.com$/],
  },
  {
    id: "restaurants-sg",
    name: "Restaurants.sg",
    kind: "restaurant-platform",
    hosts: [/(^|\.)restaurants\.sg$/],
    exclude: [/online_ordering/i],
  },
  {
    id: "umai",
    name: "Umai",
    kind: "restaurant-platform",
    hosts: [/(^|\.)umai\.io$/],
  },
  {
    id: "google-reserve",
    name: "Google Reserve",
    kind: "restaurant-platform",
    hosts: [/(^|\.)reserve\.google\.com$/],
  },
];

/** Query parameters that indicate a live availability search (dates / party size in the URL). */
const AVAILABILITY_QUERY = /[?&](arrive|arrival|arrivaldate|checkin|check_in|checkindate|startdate|datein|fromdate|adults?|rooms?)=/i;
const ENGINE_PATH = /\/(booking|book|reservations?)\/(search|availability|select|rooms?|results|step\d*|rates?)/i;

/** Link text or URL fragments that suggest a booking / reservation entry point. */
const BOOKING_HINT = /\b(book(ing)?( now| a table| your stay)?|reserv(e|ation|ations)|check availability|make a reservation|dine with us)\b/i;
const BOOKING_PATH_HINT = /\/(book|booking|bookings|reserve|reservation|reservations|availability|rooms?-?booking)(\/|$|\?|\.)/i;

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function resolve(href: string, base: string): string | null {
  try {
    const u = new URL(href, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

export interface PageScan {
  engines: EngineMatch[];
  ownEngineUrls: string[];
  bookingLinks: string[];
  phone: boolean;
  email: boolean;
}

/** Scans one HTML page for booking engines and booking entry points. */
export function scanPage(html: string, pageUrl: string): PageScan {
  const $ = cheerio.load(html);
  const pageHost = new URL(pageUrl).hostname.toLowerCase();
  const siteDomain = registrableDomain(pageHost);
  const found = new Map<string, EngineMatch>();
  const ownEngineUrls = new Set<string>();
  const bookingLinks = new Set<string>();

  const add = (sig: EngineSignature, where: EngineMatch["evidence"][number]["where"], value: string) => {
    let m = found.get(sig.id);
    if (!m) {
      m = { id: sig.id, name: sig.name, kind: sig.kind, evidence: [] };
      found.set(sig.id, m);
    }
    if (m.evidence.length < 5 && !m.evidence.some((e) => e.value === value)) {
      m.evidence.push({ where, value: value.slice(0, 300), page: pageUrl });
    }
  };

  const checkUrl = (
    raw: string | undefined,
    where: EngineMatch["evidence"][number]["where"],
    text = "",
    bookingContext = false,
  ) => {
    if (!raw) return;
    const abs = resolve(raw, pageUrl);
    if (!abs) return;
    const host = hostOf(abs);
    if (!host) return;
    for (const sig of ENGINE_SIGNATURES) {
      const hit = sig.hosts.some((re) => re.test(host)) || sig.urlPatterns?.some((re) => re.test(abs));
      if (hit && !sig.exclude?.some((re) => re.test(abs))) add(sig, where, abs);
    }
    if (where !== "link" && !bookingContext) return;
    const looksLikeBooking =
      bookingContext || BOOKING_HINT.test(text) || BOOKING_PATH_HINT.test(new URL(abs).pathname);
    if (!looksLikeBooking) return;
    bookingLinks.add(abs);
    // An engine on the venue's own domain = own/chain engine: a booking subdomain
    // (secure.example.com), a booking sub-host (permalink.example.com/booking/…), an engine-style
    // path (/booking/search), or dates/guests in the query string.
    const sameSite = registrableDomain(host) === siteDomain;
    if (!sameSite) return;
    const u = new URL(abs);
    const otherHost = host !== pageHost;
    if (
      /^(secure|book|booking|reservations?|be|res)\./.test(host) ||
      (otherHost && BOOKING_PATH_HINT.test(u.pathname)) ||
      ENGINE_PATH.test(u.pathname) ||
      AVAILABILITY_QUERY.test(u.search)
    ) {
      ownEngineUrls.add(abs);
    }
  };

  $("a[href]").each((_, el) => {
    const a = $(el);
    const text = `${a.text()} ${a.attr("aria-label") ?? ""} ${a.attr("title") ?? ""}`.replace(/\s+/g, " ").trim();
    checkUrl(a.attr("href"), "link", text);
  });
  // Lazy-loading plugins move the real iframe URL into data-* attributes.
  $("iframe").each((_, el) => {
    for (const attr of ["src", "data-src", "data-lazy-src", "data-litespeed-src"]) {
      const v = $(el).attr(attr);
      if (v && v !== "about:blank") checkUrl(v, "iframe");
    }
  });
  $("script[src]").each((_, el) => checkUrl($(el).attr("src"), "script"));
  $("form[action]").each((_, el) => checkUrl($(el).attr("action"), "form", "", BOOKING_HINT.test($(el).text())));
  // Booking widgets often keep engine URLs in <select> options ("Select hotel" → engine URL).
  $("option[value]").each((_, el) => {
    const v = $(el).attr("value") ?? "";
    if (/^https?:\/\//i.test(v)) checkUrl(v, "form", $(el).text(), true);
  });
  // data-* attributes are often used by widgets ("data-href", "data-url", "data-booking-url").
  $("[data-href],[data-url],[data-booking-url],[data-src]").each((_, el) => {
    const n = $(el);
    for (const attr of ["data-href", "data-url", "data-booking-url", "data-src"]) {
      const v = n.attr(attr);
      if (v) checkUrl(v, "link", n.text());
    }
  });

  const inlineText = $("script:not([src])")
    .map((_, el) => $(el).contents().text())
    .get()
    .join("\n");
  for (const sig of ENGINE_SIGNATURES) {
    for (const re of sig.inline ?? []) {
      const m = inlineText.match(re);
      if (m) add(sig, "inline", m[0]);
    }
    // Server-rendered page data (often HTML-escaped JSON in attributes) can name the engine.
    for (const re of sig.raw ?? []) {
      const m = html.match(re);
      if (m) add(sig, "inline", m[0]);
    }
    // Hostnames that appear inside inline scripts (e.g. configs with booking URLs).
    for (const re of sig.hosts) {
      const hostPattern = re.source.replace(/^\(\^\|\\\.\)/, "").replace(/\$$/, "");
      const m = inlineText.match(new RegExp(`[a-z0-9.-]*${hostPattern}`, "i"));
      if (m) add(sig, "inline", m[0]);
    }
  }

  return {
    engines: [...found.values()],
    ownEngineUrls: [...ownEngineUrls],
    bookingLinks: [...bookingLinks],
    phone: $('a[href^="tel:"]').length > 0,
    email: $('a[href^="mailto:"]').length > 0,
  };
}

/** Picks the best candidate reservation page (same site) to fetch next. */
export function pickReservationPage(scan: PageScan, homepageUrl: string): string | null {
  const siteDomain = registrableDomain(new URL(homepageUrl).hostname);
  const candidates = scan.bookingLinks.filter((l) => {
    const host = hostOf(l);
    return host !== null && registrableDomain(host) === siteDomain && !scan.ownEngineUrls.includes(l);
  });
  const score = (u: string) => {
    const p = new URL(u).pathname.toLowerCase();
    let s = 0;
    if (/reserv/.test(p)) s += 3;
    if (/book/.test(p)) s += 2;
    if (/dining|restaurant|rooms|stay/.test(p)) s += 1;
    s -= p.split("/").length * 0.1;
    return s;
  };
  const home = new URL(homepageUrl);
  const sorted = candidates
    .filter((u) => {
      const x = new URL(u);
      return x.pathname !== home.pathname || x.search !== home.search;
    })
    .sort((a, b) => score(b) - score(a));
  return sorted[0] ?? null;
}

/** Merges per-page scans into a final booking classification. */
export function classifyBooking(
  pages: PageScan[],
  reservationPage: BookingResult["reservationPage"],
  venueType?: VenueType,
): BookingResult {
  const merged = new Map<string, EngineMatch>();
  for (const p of pages) {
    for (const e of p.engines) {
      const m = merged.get(e.id);
      if (!m) merged.set(e.id, { ...e, evidence: [...e.evidence] });
      else m.evidence.push(...e.evidence.filter((x) => !m.evidence.some((y) => y.value === x.value)));
    }
  }
  const ownUrls = Array.from(new Set(pages.flatMap((p) => p.ownEngineUrls)));
  if (ownUrls.length) {
    merged.set("own", {
      id: "own",
      name: "Own / chain booking engine",
      kind: "own-engine",
      evidence: ownUrls.slice(0, 5).map((u) => ({ where: "link" as const, value: u, page: "" })),
    });
  }
  const engines = [...merged.values()].sort((a, b) => b.evidence.length - a.evidence.length);
  // The engine that matches the venue type wins (a hotel's room engine beats the SevenRooms link of
  // its restaurant); then direct link evidence beats inline mentions; own engine is the fallback.
  const kindBonus = (k: EngineKind): number => {
    if (venueType === "hotel") return k === "hotel-engine" ? 30 : k === "own-engine" ? 20 : 0;
    if (venueType === "restaurant") return k === "restaurant-platform" ? 30 : k === "own-engine" ? 5 : 10;
    return k === "own-engine" ? 0 : 10;
  };
  const rank = (e: EngineMatch) =>
    kindBonus(e.kind) + (e.evidence.some((x) => x.where !== "inline") ? 5 : 0) + Math.min(e.evidence.length, 5);
  const primary = engines.length ? [...engines].sort((a, b) => rank(b) - rank(a))[0] : null;
  const phone = pages.some((p) => p.phone);
  const email = pages.some((p) => p.email);
  const kind: EngineKind = primary ? primary.kind : phone || email ? "contact-only" : "none";
  const notes = primary ? (ENGINE_SIGNATURES.find((s) => s.id === primary.id)?.agentNotes ?? []) : [];
  return { primary, engines, kind, reservationPage, contact: { phone, email }, agentNotes: notes };
}
