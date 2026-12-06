/**
 * Booking attribution: joins booking events (engine export CSV, webhook NDJSON, or confirmation-page
 * hits) to sessions. Methods, strongest first:
 *   token        the booking echoes the handoff token (al_sid) from a session's handoff URL      ~0.95
 *   confirmation a session hit the confirmation / thank-you page within ±10 min of the booking  0.8 ÷ candidates
 *   time-window  a session handed off to the same engine within `windowMinutes` before it       0.55 ÷ candidates
 * When several sessions fit, the booking is split between them (fractional credit) and the
 * confidence drops accordingly. Everything else is "unattributed".
 */
import type { BookingEvent, Session, TrafficClass } from "./types.js";
import { TRAFFIC_CLASSES } from "./types.js";

export interface AttributionOptions {
  windowMinutes?: number;
  confirmationToleranceMinutes?: number;
}

export interface AttributedBooking {
  booking: BookingEvent;
  method: "token" | "confirmation" | "time-window" | "none";
  confidence: number;
  /** Session ids with their share of the booking (shares sum to 1 when attributed). */
  sessions: { id: string; class: TrafficClass; share: number }[];
}

export interface AttributionSummary {
  bookings: number;
  attributed: number;
  byClass: Record<TrafficClass | "unattributed", { bookings: number; highConfidence: number; value: number }>;
  byMethod: Record<AttributedBooking["method"], number>;
  rows: AttributedBooking[];
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const pick = (o: Record<string, string | undefined>, ...keys: string[]) => {
  for (const k of keys) if (o[k] != null && o[k] !== "") return o[k];
  return undefined;
};

function toBooking(o: Record<string, string | undefined>, i: number): BookingEvent | null {
  const raw = pick(o, "time", "created_at", "booked_at", "timestamp", "booking_time", "createdat");
  const t = raw ? Date.parse(/^\d+$/.test(raw) ? new Date(Number(raw) * (raw.length <= 10 ? 1000 : 1)).toISOString() : raw) : NaN;
  if (Number.isNaN(t)) return null;
  const value = Number(pick(o, "value", "amount", "total", "revenue"));
  return {
    id: pick(o, "id", "booking_id", "confirmation", "confirmation_number", "reservation_id") ?? `booking-${i + 1}`,
    time: new Date(t).toISOString(),
    engine: pick(o, "engine", "booking_engine", "channel_host"),
    token: pick(o, "token", "al_sid", "tracking", "src", "utm_content"),
    value: Number.isFinite(value) ? value : undefined,
    currency: pick(o, "currency"),
    source: pick(o, "source", "channel"),
  };
}

/** Booking-engine export (CSV with a header row). Unknown columns are ignored. */
export function parseBookingsCsv(text: string): BookingEvent[] {
  const rows = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
  if (!rows.length) return [];
  const header = splitCsvLine(rows[0]).map((h) => h.toLowerCase().replace(/\s+/g, "_"));
  return rows
    .slice(1)
    .map((l, i) => {
      const cells = splitCsvLine(l);
      return toBooking(Object.fromEntries(header.map((h, j) => [h, cells[j]])), i);
    })
    .filter((b): b is BookingEvent => b != null);
}

/** Webhook payloads saved as NDJSON or a JSON array. */
export function parseBookingsJson(text: string): BookingEvent[] {
  const t = text.trim();
  const objs: Record<string, unknown>[] = t.startsWith("[") ? JSON.parse(t) : t.split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  return objs
    .map((o, i) => toBooking(Object.fromEntries(Object.entries(o).map(([k, v]) => [k.toLowerCase(), v == null ? undefined : String(v)])), i))
    .filter((b): b is BookingEvent => b != null);
}

const engineMatch = (a?: string, b?: string) => !a || !b || a.toLowerCase().includes(b.toLowerCase()) || b.toLowerCase().includes(a.toLowerCase());

export function attributeBookings(sessions: Session[], bookings: BookingEvent[], opts: AttributionOptions = {}): AttributionSummary {
  const windowMs = (opts.windowMinutes ?? 45) * 60_000;
  const tolMs = (opts.confirmationToleranceMinutes ?? 10) * 60_000;
  const byToken = new Map<string, Session>();
  for (const s of sessions) for (const h of s.handoffs) if (h.token) byToken.set(h.token, s);

  const rows: AttributedBooking[] = bookings.map((b) => {
    const t = Date.parse(b.time);
    if (b.token && byToken.has(b.token)) {
      const s = byToken.get(b.token)!;
      return { booking: b, method: "token", confidence: 0.95, sessions: [{ id: s.id, class: s.classification.class, share: 1 }] };
    }
    const conf = sessions.filter((s) => s.funnel.confirmation && Math.abs(Date.parse(s.end) - t) <= tolMs);
    if (conf.length) {
      return {
        booking: b,
        method: "confirmation",
        confidence: Math.round((0.8 / conf.length) * 100) / 100,
        sessions: conf.map((s) => ({ id: s.id, class: s.classification.class, share: 1 / conf.length })),
      };
    }
    const win = sessions.filter((s) => s.handoffs.some((h) => engineMatch(h.engine, b.engine) && Date.parse(h.time) <= t && t - Date.parse(h.time) <= windowMs));
    if (win.length) {
      return {
        booking: b,
        method: "time-window",
        confidence: Math.round((0.55 / win.length) * 100) / 100,
        sessions: win.map((s) => ({ id: s.id, class: s.classification.class, share: 1 / win.length })),
      };
    }
    return { booking: b, method: "none", confidence: 0, sessions: [] };
  });

  const byClass = Object.fromEntries([...TRAFFIC_CLASSES, "unattributed"].map((c) => [c, { bookings: 0, highConfidence: 0, value: 0 }])) as AttributionSummary["byClass"];
  const byMethod: AttributionSummary["byMethod"] = { token: 0, confirmation: 0, "time-window": 0, none: 0 };
  for (const r of rows) {
    byMethod[r.method]++;
    if (!r.sessions.length) {
      byClass.unattributed.bookings++;
      byClass.unattributed.value += r.booking.value ?? 0;
      continue;
    }
    for (const s of r.sessions) {
      const c = byClass[s.class];
      c.bookings += s.share;
      c.value += (r.booking.value ?? 0) * s.share;
      if (r.confidence >= 0.75) c.highConfidence += s.share;
    }
  }
  for (const c of Object.values(byClass)) {
    c.bookings = Math.round(c.bookings * 100) / 100;
    c.highConfidence = Math.round(c.highConfidence * 100) / 100;
    c.value = Math.round(c.value);
  }
  return { bookings: bookings.length, attributed: rows.filter((r) => r.sessions.length).length, byClass, byMethod, rows };
}
