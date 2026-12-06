/** Types for agent journeys: an AI agent operating a venue's booking UI up to (never past) live availability. */

import type { VenueType } from "../types.js";

/** The concrete request the agent tries to check, e.g. "2 adults, 20–22 Dec" or "table for 2, Sat 7:30pm". */
export interface JourneyRequest {
  type: VenueType;
  /** Hotel: check-in date (YYYY-MM-DD). Restaurant: the dining date. */
  date: string;
  /** Hotel only: check-out date (YYYY-MM-DD). */
  checkout?: string;
  /** Restaurant only: preferred time, 24h "HH:MM". */
  time?: string;
  /** Adults (hotel) or covers (restaurant). */
  party: number;
}

export type JourneyOutcome =
  | "reached_availability"
  | "no_availability_shown"
  | "blocked"
  | "stopped_at_pii_gate"
  | "gave_up"
  | "error";

export type FrictionKind =
  | "date_picker_misfire"
  | "guest_count_reset"
  | "popup_or_cookie_wall"
  | "captcha_or_bot_wall"
  | "new_tab_handover"
  | "iframe_handover"
  | "js_only_engine"
  | "closed_on_requested_day"
  | "other";

export interface FrictionEvent {
  kind: FrictionKind;
  step: number;
  detail: string;
  /** "detector" = found by AgentLens heuristics; "agent" = reported by the agent; "research" = from the manual study. */
  source: "detector" | "agent" | "research";
}

/** One interactive element as the agent (and the safety rails) see it. */
export interface ElementInfo {
  /** Stable reference for this snapshot, e.g. "e12" or "f1e3" (frame 1). */
  ref: string;
  tag: string;
  role: string;
  /** Accessible name / visible text, trimmed. */
  name: string;
  /** <input type>, if any. */
  inputType?: string;
  /** name / id / autocomplete / placeholder / aria-label / label text — everything that hints what a field is for. */
  hints: string[];
  value?: string;
  /** For <select>: option labels. */
  options?: string[];
  /** Element sits inside a <form>; index into PageState.forms. */
  form?: number;
  /** Element submits its form (button[type=submit], input[type=submit]). */
  submits?: boolean;
  /** Link target, if any. */
  href?: string;
  /** Opens in a new tab (target=_blank). */
  newTab?: boolean;
  disabled?: boolean;
}

export interface FormInfo {
  index: number;
  action?: string;
  method?: string;
  /** Refs of fields in the form (inputs, selects, textareas). */
  fields: string[];
}

/** A snapshot of the page the agent is looking at. */
export interface PageState {
  url: string;
  title: string;
  /** Visible text, condensed and truncated. */
  text: string;
  elements: ElementInfo[];
  forms: FormInfo[];
  /** URLs of child frames (booking widgets often live in iframes). */
  frames: string[];
  /** Number of open tabs in the session. */
  tabs: number;
  /** Visible-text length of the raw server HTML of the main document (low = JS-only page), when known. */
  serverTextChars?: number;
}

export type ActionKind = "click" | "type" | "select" | "scroll" | "wait" | "back";

export interface AgentAction {
  kind: ActionKind;
  ref?: string;
  /** Text to type, or option label to select. */
  value?: string;
  /** Scroll direction. */
  direction?: "down" | "up";
  /** Wait, in ms (capped). */
  ms?: number;
  /** The agent's short reason for this action (kept in the trace). */
  reason?: string;
}

export interface AvailabilitySummary {
  /** Did the requested date/time/party show as bookable? */
  requested: "available" | "unavailable" | "unknown";
  /** e.g. "10 room types from SGD 2,300/night" or "7:30pm full". */
  headline: string;
  /** Room types with prices, or alternative time slots. */
  options: { label: string; price?: string }[];
  currency?: string;
  /** Cheapest price seen, as displayed. */
  fromPrice?: string;
  notes?: string;
}

/** What the policy (LLM or script) decides each turn. */
export type Decision =
  | { type: "act"; action: AgentAction }
  | { type: "report_friction"; kind: FrictionKind; detail: string }
  | { type: "finish"; outcome: Exclude<JourneyOutcome, "error" | "stopped_at_pii_gate">; summary?: AvailabilitySummary; note?: string };

export type GuardVerdict = { allow: true } | { allow: false; rule: SafetyRule; reason: string; stop: boolean };

export type SafetyRule =
  | "pii_gate"
  | "pii_value"
  | "commit_button"
  | "form_submit"
  | "domain_allowlist"
  | "robots"
  | "results_reached"
  | "step_budget"
  | "time_budget";

export interface JourneyStep {
  n: number;
  /** ms since the journey started. */
  t: number;
  url: string;
  title: string;
  action?: AgentAction;
  /** The element the action targeted, as the guard saw it. */
  target?: Pick<ElementInfo, "ref" | "role" | "name" | "tag" | "inputType">;
  /** Safety decision for this step. */
  guard: { allowed: boolean; rule?: SafetyRule; reason?: string };
  /** Screenshot path relative to the journey directory. */
  screenshot?: string;
  durationMs: number;
  note?: string;
}

export interface SafetyEvent {
  step: number;
  rule: SafetyRule;
  reason: string;
  /** Did the rail end the journey? */
  stopped: boolean;
}

export interface JourneyTrace {
  schemaVersion: 1;
  runner: { name: "agentlens-journey"; version: string };
  mode: "live" | "replay";
  /** Where a replay came from (e.g. the manual round-2 research). */
  provenance?: string;
  /** What the manual study recorded for this venue (replays only): agent product and wall-clock time. */
  observed?: { agent: string; durationSec?: number; date: string };
  policy: { kind: "llm" | "scripted"; model?: string };
  startedAt: string;
  venue: { slug?: string; name?: string; url: string; host: string };
  request: JourneyRequest;
  outcome: JourneyOutcome;
  outcomeDetail: string;
  durationMs: number;
  steps: JourneyStep[];
  friction: FrictionEvent[];
  safety: SafetyEvent[];
  availability: AvailabilitySummary | null;
  /** Booking engine host the journey ended on, if any (e.g. be.synxis.com). */
  engineHost: string | null;
  /** Domains visited, in order. */
  domains: string[];
  budget: { maxSteps: number; maxMs: number };
  usage?: { inputTokens: number; outputTokens: number; calls: number };
  error?: string;
}

export interface JourneyIndexEntry {
  slug: string;
  name: string;
  type: VenueType;
  outcome: JourneyOutcome;
  outcomeDetail: string;
  durationMs: number;
  steps: number;
  friction: FrictionKind[];
  engineHost: string | null;
  headline: string | null;
  mode: JourneyTrace["mode"];
  startedAt: string;
}
