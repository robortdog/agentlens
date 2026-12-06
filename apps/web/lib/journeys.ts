import fs from "node:fs";
import path from "node:path";
import type { FrictionKind, JourneyIndexEntry, JourneyOutcome, JourneyTrace, SafetyRule } from "@scanner/journey/types";
import type { Tone } from "@/lib/data";

/** Journeys are produced by `npm run journeys` (live) or `npm run journeys:replay` and read at build time. */
const JOURNEYS_DIR = path.join(process.cwd(), "..", "..", "data", "journeys");

export function loadJourneyIndex(): JourneyIndexEntry[] {
  const file = path.join(JOURNEYS_DIR, "index.json");
  if (!fs.existsSync(file)) return [];
  return (JSON.parse(fs.readFileSync(file, "utf8")) as { journeys: JourneyIndexEntry[] }).journeys;
}

export function loadJourney(slug: string): JourneyTrace | null {
  const file = path.join(JOURNEYS_DIR, slug, "trace.json");
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as JourneyTrace) : null;
}

export function journeyMap(): Map<string, JourneyIndexEntry> {
  return new Map(loadJourneyIndex().map((j) => [j.slug, j]));
}

export const OUTCOME: Record<JourneyOutcome, { en: string; short: string; zh: string; tone: Tone }> = {
  reached_availability: { en: "Reached availability", short: "Reached", zh: "查到实时空房/空位", tone: "good" },
  no_availability_shown: { en: "No availability shown", short: "None shown", zh: "未显示可订情况", tone: "warning" },
  stopped_at_pii_gate: { en: "Stopped at PII gate", short: "PII gate", zh: "在个人信息页停止", tone: "warning" },
  blocked: { en: "Blocked", short: "Blocked", zh: "被拦截", tone: "critical" },
  gave_up: { en: "Gave up", short: "Gave up", zh: "放弃", tone: "serious" },
  error: { en: "Error", short: "Error", zh: "出错", tone: "critical" },
};

export const FRICTION: Record<FrictionKind, { en: string; zh: string }> = {
  date_picker_misfire: { en: "Date picker misfire", zh: "日期选择出错" },
  guest_count_reset: { en: "Guest count reset", zh: "人数被重置" },
  popup_or_cookie_wall: { en: "Pop-up / cookie wall", zh: "弹窗 / Cookie 墙" },
  captcha_or_bot_wall: { en: "Captcha / bot wall", zh: "验证码 / 机器人墙" },
  new_tab_handover: { en: "New-tab handover", zh: "新标签页跳转" },
  iframe_handover: { en: "Iframe handover", zh: "iframe 嵌入" },
  js_only_engine: { en: "JS-only engine", zh: "纯 JS 引擎" },
  closed_on_requested_day: { en: "Closed that day", zh: "当日休息" },
  other: { en: "Other", zh: "其他" },
};

export const RULE: Record<SafetyRule, string> = {
  pii_gate: "PII gate",
  pii_value: "Personal data refused",
  commit_button: "Commit button refused",
  form_submit: "Form submit refused",
  domain_allowlist: "Off allowlist",
  robots: "robots.txt",
  results_reached: "Stopped at results",
  step_budget: "Step budget",
  time_budget: "Time budget",
};

export const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export function shot(slug: string, file?: string): string | null {
  return file ? `${BASE}/journeys/${slug}/${file}` : null;
}

export function seconds(ms: number): string {
  return `${Math.round(ms / 1000)} s`;
}

export function requestLabel(t: JourneyTrace): string {
  const r = t.request;
  const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  if (r.type === "hotel") return `${r.party} adults · ${fmt(r.date)} – ${fmt(r.checkout ?? r.date)}`;
  return `Table for ${r.party} · ${fmt(r.date)}${r.time ? ` · ${r.time}` : ""}`;
}

export function actionLabel(s: JourneyTrace["steps"][number]): string {
  const a = s.action;
  if (!a) return s.note ?? "Opened page";
  const t = s.target ? `${s.target.name || s.target.ref}` : "";
  switch (a.kind) {
    case "click":
      return `Click “${t}”`;
    case "type":
      return `Type “${a.value}” into “${t}”`;
    case "select":
      return `Choose “${a.value}” in “${t}”`;
    case "scroll":
      return `Scroll ${a.direction ?? "down"}`;
    case "wait":
      return "Wait";
    case "back":
      return "Go back";
  }
}
