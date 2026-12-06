import type { FunnelStep, TrafficClass } from "./types.js";

/** Display labels, shared by the CLI, the HTML report and the dashboard. Colours are the dataviz reference palette (AI classes = slots 1–4, validated for CVD separation); the dashboard uses CSS variables with dark-mode steps. */
export const CLASS_LABEL: Record<TrafficClass, { en: string; short: string; zh: string; color: string }> = {
  human: { en: "Human", short: "Human", zh: "真人", color: "#8a8a8a" },
  ai_agent_browser: { en: "AI agent browser", short: "Agent browser", zh: "AI 代理浏览器", color: "#257de0" },
  ai_user_fetcher: { en: "AI user-triggered fetcher", short: "AI fetcher", zh: "AI 用户触发抓取", color: "#f47230" },
  ai_search_crawler: { en: "AI search crawler", short: "AI search", zh: "AI 搜索爬虫", color: "#00b894" },
  ai_training_crawler: { en: "AI training crawler", short: "AI training", zh: "AI 训练爬虫", color: "#f2a600" },
  search_crawler: { en: "Search crawler", short: "Search", zh: "搜索引擎爬虫", color: "#008a17" },
  unknown_bot: { en: "Unknown / spoofed bot", short: "Other bot", zh: "未知 / 伪造机器人", color: "#ee7fac" },
};

export const FUNNEL_LABEL: Record<FunnelStep, { hotel: string; restaurant: string; zh: string }> = {
  landing: { hotel: "Visited site", restaurant: "Visited site", zh: "访问官网" },
  content: { hotel: "Rooms / offers", restaurant: "Menu / dining", zh: "客房 / 菜单" },
  handoff: { hotel: "Booking-engine handoff", restaurant: "Booking-engine handoff", zh: "跳转预订引擎" },
  confirmation: { hotel: "Confirmation page", restaurant: "Confirmation page", zh: "预订确认页" },
};
