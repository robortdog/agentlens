import fs from "node:fs";
import path from "node:path";
import type { TrafficReport } from "@traffic/report";
import type { FunnelStep, TrafficClass } from "@traffic/types";

/** Reports are produced by `npm run traffic:demo` (synthetic) or `agentlens traffic … --out data/traffic`. */
const DIR = path.join(process.cwd(), "..", "..", "data", "traffic");
const REGISTRY = path.join(process.cwd(), "..", "..", "packages", "traffic", "data", "bots.json");

export interface TrafficIndexEntry {
  slug: string;
  name: string;
  type: "hotel" | "restaurant";
  file: string;
}

export function loadTrafficIndex(): { synthetic: boolean; reports: TrafficIndexEntry[] } {
  const f = path.join(DIR, "index.json");
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : { synthetic: false, reports: [] };
}

export function loadTrafficReport(slug: string): TrafficReport | null {
  const e = loadTrafficIndex().reports.find((r) => r.slug === slug);
  const f = e && path.join(DIR, e.file);
  return f && fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as TrafficReport) : null;
}

export interface RegistrySummary {
  version: string;
  sources: { id: string; url: string; checked: string | null; note?: string }[];
  bots: { id: string; name: string; vendor: string; class: TrafficClass; tokens: string[]; ipLists?: string[]; rdns?: string[]; signatureAgents?: string[]; source: string }[];
}

export function loadRegistry(): RegistrySummary {
  return JSON.parse(fs.readFileSync(REGISTRY, "utf8"));
}

/** Order used everywhere: AI classes first (categorical slots 1–4), then the rest. */
export const CLASSES: TrafficClass[] = ["ai_agent_browser", "ai_user_fetcher", "ai_search_crawler", "ai_training_crawler", "human", "search_crawler", "unknown_bot"];
export const AI: TrafficClass[] = CLASSES.slice(0, 4);

export const CLASS: Record<TrafficClass, { en: string; short: string; zh: string; color: string; what: string }> = {
  ai_agent_browser: { en: "AI agent browser", short: "Agent browser", zh: "AI 代理浏览器", color: "var(--c-agent)", what: "A real browser driven by an AI agent for a person (Gemini Task, Perplexity Computer, Claude-Agent, ChatGPT agent). Declared, signed, or inferred." },
  ai_user_fetcher: { en: "AI user-triggered fetcher", short: "AI fetcher", zh: "AI 用户触发抓取", color: "var(--c-fetcher)", what: "A one-off page fetch because someone asked an assistant (ChatGPT-User, Claude-User, Perplexity-User)." },
  ai_search_crawler: { en: "AI search crawler", short: "AI search", zh: "AI 搜索爬虫", color: "var(--c-aisearch)", what: "Indexes pages for AI answer engines (OAI-SearchBot, PerplexityBot, Claude-SearchBot)." },
  ai_training_crawler: { en: "AI training crawler", short: "AI training", zh: "AI 训练爬虫", color: "var(--c-training)", what: "Collects content for model training (GPTBot, ClaudeBot, CCBot, Bytespider, meta-externalagent)." },
  human: { en: "Human", short: "Human", zh: "真人", color: "var(--c-human)", what: "A person in a normal browser. Includes people who clicked a link in an AI answer." },
  search_crawler: { en: "Search crawler", short: "Search", zh: "搜索引擎爬虫", color: "var(--c-search)", what: "Classic search engines (Googlebot, Bingbot, Applebot)." },
  unknown_bot: { en: "Unknown / spoofed bot", short: "Other bot", zh: "未知 / 伪造机器人", color: "var(--c-other)", what: "Scripts, SEO tools, and anything wearing a famous bot's name from the wrong IP." },
};

export const STEP: Record<FunnelStep, { hotel: string; restaurant: string; zh: string }> = {
  landing: { hotel: "Visited", restaurant: "Visited", zh: "访问" },
  content: { hotel: "Rooms / offers", restaurant: "Menu", zh: "客房 / 菜单" },
  handoff: { hotel: "Engine handoff", restaurant: "Engine handoff", zh: "跳转预订引擎" },
  confirmation: { hotel: "Confirmation", restaurant: "Confirmation", zh: "确认页" },
};

export const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");
export const aiSessions = (r: TrafficReport) => AI.reduce((n, c) => n + r.classes[c].sessions, 0);
export const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Singapore" }) : "—");
export const money = (n: number) => `S$${Math.round(n).toLocaleString("en-SG")}`;
