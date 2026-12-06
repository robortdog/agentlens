/** The seven traffic classes AgentLens reports. */
export type TrafficClass =
  | "human"
  | "search_crawler"
  | "ai_training_crawler"
  | "ai_search_crawler"
  | "ai_user_fetcher"
  | "ai_agent_browser"
  | "unknown_bot";

export const TRAFFIC_CLASSES: TrafficClass[] = [
  "human",
  "ai_agent_browser",
  "ai_user_fetcher",
  "ai_search_crawler",
  "ai_training_crawler",
  "search_crawler",
  "unknown_bot",
];

export const AI_CLASSES: TrafficClass[] = ["ai_agent_browser", "ai_user_fetcher", "ai_search_crawler", "ai_training_crawler"];

/** One HTTP request, normalised from any supported log format. */
export interface LogRecord {
  /** ISO 8601 timestamp. */
  time: string;
  /** Client IP as logged (may already be hashed by the site; then IP verification is skipped). */
  ip: string;
  method: string;
  host?: string;
  /** Path + query string. */
  path: string;
  status: number;
  bytes?: number;
  referer?: string;
  userAgent: string;
  /** Autonomous system number of the client, when the log carries it (Cloudflare). */
  asn?: number;
  /** Lower-cased request headers, when the log carries them (Cloudflare RequestHeaders, custom nginx formats). */
  headers?: Record<string, string>;
  /** Source line number, for error messages. */
  line?: number;
}

export type Verification =
  /** IP is inside the vendor's published ranges, FCrDNS matched, or a Web Bot Auth signature verified. */
  | "verified"
  /** Signed with Web Bot Auth and structurally valid, but no key was available to check the signature. */
  | "signed"
  /** The vendor publishes no IP list / rDNS we can check, or the IP is hashed. */
  | "unverifiable"
  /** Claims to be a vendor bot, but the IP is outside the vendor's published ranges. */
  | "spoofed"
  | "n/a";

export interface Reason {
  /** Short machine-readable signal id, e.g. "ua-token", "ip-range", "headless-ua". */
  signal: string;
  /** Human-readable explanation. */
  detail: string;
  /** Weight this signal added to the agent-browser probability (heuristics only). */
  weight?: number;
}

export interface Classification {
  class: TrafficClass;
  /** 0–1. Rules backed by verification are ~0.99; heuristics are probabilistic. */
  confidence: number;
  /** Registry id of the matched bot (bots.json), if any. */
  botId?: string;
  botName?: string;
  vendor?: string;
  verification: Verification;
  /** For spoofed requests: the bot the User-Agent claimed to be. */
  claimed?: string;
  /** Probability (0–1) that a browser-looking session is driven by an AI agent; set for human / agent-browser. */
  agentProbability?: number;
  /** Which rule decided: declared UA token, Web Bot Auth, heuristics, generic bot pattern, or default. */
  method: "web-bot-auth" | "ua-token" | "heuristics" | "generic-bot" | "default";
  reasons: Reason[];
}

export interface Session {
  id: string;
  ip: string;
  userAgent: string;
  start: string;
  end: string;
  requests: LogRecord[];
  /** Page views (HTML-ish requests, not assets). */
  pages: string[];
  classification: Classification;
  funnel: FunnelReach;
  /** Booking-engine handoffs seen in this session. */
  handoffs: Handoff[];
  /** A person who arrived by clicking a link in an AI assistant's answer (referrer chatgpt.com, perplexity.ai…). */
  aiReferral?: string;
}

export type FunnelStep = "landing" | "content" | "handoff" | "confirmation";
export const FUNNEL_STEPS: FunnelStep[] = ["landing", "content", "handoff", "confirmation"];
export type FunnelReach = Record<FunnelStep, boolean>;

export interface Handoff {
  time: string;
  /** Booking-engine host, when known (redirect target or ?engine= / outbound URL). */
  engine?: string;
  /** The request path that handed off. */
  path: string;
  /** Attribution token found in the handoff URL (e.g. al_sid), if any. */
  token?: string;
}

export interface BookingEvent {
  id: string;
  time: string;
  engine?: string;
  /** Token echoed back by the engine (e.g. from the handoff URL's al_sid). */
  token?: string;
  value?: number;
  currency?: string;
  /** Free-form source label, e.g. "synxis-export", "confirmation-hit". */
  source?: string;
}
