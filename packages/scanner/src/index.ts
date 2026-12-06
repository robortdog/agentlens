export { scan } from "./scan.js";
export type { ScanOptions } from "./scan.js";
export { scoreScan, gradeFor, AGENT_PROVEN_ENGINES } from "./score.js";
export { formatSummary } from "./report.js";
export { runBatch, rebuildIndex, parseCsv, toVenues, toLeaderboard } from "./batch.js";
export type { LeaderboardEntry, VenueRow } from "./batch.js";
export { analyzeRobots, parseRobots, isAllowed, AI_AGENTS } from "./checks/robots.js";
export { analyzeSchema } from "./checks/schema.js";
export { scanPage, classifyBooking, pickReservationPage, ENGINE_SIGNATURES } from "./checks/booking.js";
export { evaluateProbe, compareAccess, detectCdn } from "./checks/access.js";
export { realFetcher, politeFetcher, normalizeUrl, SCANNER_UA, AGENT_UA, BROWSER_UA } from "./http.js";
export type { Fetcher, FetchOptions } from "./http.js";
export type * from "./types.js";

// Phase 2 — agent journeys
export { runJourney, DEFAULT_BUDGET, JOURNEY_VERSION } from "./journey/runner.js";
export type { Driver, Policy, Observation, RunOptions } from "./journey/runner.js";
export * as journeySafety from "./journey/safety.js";
export { detectResults, detectFriction, detectBotWall, detectCookieWall } from "./journey/detect.js";
export { SimDriver, ScriptedPolicy, VirtualClock, loadScenario } from "./journey/sim.js";
export type { Scenario, SimSite, SimPage, ScriptStep } from "./journey/sim.js";
export { LlmPolicy, TOOLS as JOURNEY_TOOLS, DEFAULT_MODEL as JOURNEY_DEFAULT_MODEL } from "./journey/agent.js";
export { runLiveJourney, runReplayJourney, runJourneyBatch, rebuildJourneyIndex, formatTrace, parseRequest, DEFAULT_REQUESTS } from "./journey/journeys.js";
export type * from "./journey/types.js";
