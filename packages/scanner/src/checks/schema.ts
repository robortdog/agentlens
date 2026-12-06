import * as cheerio from "cheerio";
import type { SchemaEntity, SchemaResult } from "../types.js";

/** schema.org types that describe a bookable hospitality venue (incl. common subtypes). */
export const RELEVANT_TYPES = new Set([
  "Hotel",
  "LodgingBusiness",
  "Resort",
  "Hostel",
  "Motel",
  "BedAndBreakfast",
  "Restaurant",
  "FoodEstablishment",
  "BarOrPub",
  "CafeOrCoffeeShop",
  "Bakery",
  "FastFoodRestaurant",
  "Winery",
  "Brewery",
]);

type Json = Record<string, unknown>;

function asArray<T>(v: T | T[] | undefined | null): T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

function typesOf(node: Json): string[] {
  return asArray(node["@type"] as string | string[]).map((t) => String(t).replace(/^https?:\/\/schema\.org\//, ""));
}

/** Walks a JSON-LD document and yields every object node (handles @graph, arrays, nesting). */
function* walk(node: unknown, depth = 0): Generator<Json> {
  if (depth > 8 || node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) yield* walk(n, depth + 1);
    return;
  }
  const obj = node as Json;
  if (obj["@type"]) yield obj;
  for (const [k, v] of Object.entries(obj)) {
    if (k === "@context") continue;
    if (v && typeof v === "object") yield* walk(v, depth + 1);
  }
}

function present(v: unknown): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v === "string") return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

function hasReserveAction(node: Json): boolean {
  for (const action of asArray(node["potentialAction"] as Json | Json[])) {
    if (action && typeof action === "object" && typesOf(action).some((t) => /Reserve|Reservation|Book/i.test(t))) {
      return true;
    }
  }
  return false;
}

function toEntity(node: Json): SchemaEntity {
  const accepts = node["acceptsReservations"];
  return {
    type: typesOf(node),
    name: typeof node["name"] === "string" ? (node["name"] as string) : null,
    fields: {
      address: present(node["address"]),
      telephone: present(node["telephone"]),
      priceRange: present(node["priceRange"]),
      openingHours: present(node["openingHours"]) || present(node["openingHoursSpecification"]),
      acceptsReservations:
        accepts === undefined ? null : typeof accepts === "boolean" ? accepts : String(accepts),
      reserveAction: hasReserveAction(node),
      geo: present(node["geo"]),
      url: present(node["url"]),
    },
  };
}

export function completeness(e: SchemaEntity): number {
  const f = e.fields;
  return (
    Number(f.address) +
    Number(f.telephone) +
    Number(f.priceRange) +
    Number(f.openingHours) +
    Number(f.acceptsReservations !== null && f.acceptsReservations !== false) +
    Number(f.reserveAction) * 2 +
    Number(f.geo) +
    Number(f.url)
  );
}

export function analyzeSchema(html: string): SchemaResult {
  const $ = cheerio.load(html);
  const blocks = $('script[type="application/ld+json"]');
  let parseErrors = 0;
  const allTypes = new Set<string>();
  const relevant: SchemaEntity[] = [];

  blocks.each((_, el) => {
    const raw = $(el).contents().text().trim();
    if (!raw) return;
    let doc: unknown;
    try {
      doc = JSON.parse(raw);
    } catch {
      // Some CMSs emit trailing commas or HTML comments; try a light clean-up once.
      try {
        doc = JSON.parse(raw.replace(/<!--|-->/g, "").replace(/,\s*([}\]])/g, "$1"));
      } catch {
        parseErrors++;
        return;
      }
    }
    for (const node of walk(doc)) {
      const types = typesOf(node);
      types.forEach((t) => allTypes.add(t));
      if (types.some((t) => RELEVANT_TYPES.has(t))) relevant.push(toEntity(node));
    }
  });

  const best = relevant.length ? [...relevant].sort((a, b) => completeness(b) - completeness(a))[0] : null;
  return { jsonLdBlocks: blocks.length, parseErrors, allTypes: [...allTypes].sort(), relevant, best };
}
