/** Per-site funnel configuration. Defaults cover common hotel / restaurant URL shapes. */
export interface SiteConfig {
  name: string;
  type: "hotel" | "restaurant";
  /** Regexes (strings) matched against the path. */
  landing: string[];
  content: string[];
  handoff: string[];
  confirmation: string[];
  /** Booking-engine hosts: a page whose query string points at one of these counts as a handoff. */
  engines: string[];
  /** Query parameter carrying the attribution token on handoff URLs (set by the snippet or your /book redirect). */
  tokenParam: string;
  /** Path the snippet beacons to (its hits carry automation signals and are not counted as pages). */
  beaconPath: string;
  /** Inactivity gap that ends a session, minutes. */
  sessionGapMinutes: number;
  /** IANA time zone for daily buckets, e.g. "Asia/Singapore". */
  timezone: string;
}

export const DEFAULT_ENGINES = [
  "be.synxis.com",
  "synxis.com",
  "sevenrooms.com",
  "tablecheck.com",
  "chope.co",
  "opentable.com",
  "resy.com",
  "quandoo.com",
  "siteminder.com",
  "thebookingbutton.com",
  "book-directonline.com",
  "travelclick.com",
  "ihotelier.com",
  "cloudbeds.com",
  "mews.com",
  "booking.com",
];

export function defaultSite(type: "hotel" | "restaurant" = "hotel", name = "site"): SiteConfig {
  return {
    name,
    type,
    landing: ["^/$", "^/(en|zh|ja)/?$", "^/index\\.html?$"],
    content:
      type === "hotel"
        ? ["^/(en/)?(rooms|suites|accommodation|stay|offers|packages)(/|$)"]
        : ["^/(en/)?(menu|menus|dining|private-dining|events|about)(/|$)"],
    handoff: ["^/(en/)?(book|booking|reserve|reservations?|availability)(/|\\?|$)", "^/go/"],
    confirmation: ["^/(en/)?(booking|reservations?)/(confirm|confirmation|thank-?you|complete)", "^/thank-?you"],
    engines: DEFAULT_ENGINES,
    tokenParam: "al_sid",
    beaconPath: "/_al/b",
    sessionGapMinutes: 30,
    timezone: "Asia/Singapore",
  };
}

export function mergeSite(partial: Partial<SiteConfig> & { type?: "hotel" | "restaurant" }): SiteConfig {
  return { ...defaultSite(partial.type ?? "hotel", partial.name), ...partial };
}
