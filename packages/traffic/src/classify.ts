import { checkWebBotAuth, type KeyDirectories } from "./webbotauth.js";
import { AGENT_THRESHOLD, POSSIBLE_THRESHOLD, scoreAgentBrowser, type SessionFeatures } from "./heuristics.js";
import { verifyBotIp, type RdnsResults } from "./verify.js";
import { defaultRegistry, type Registry } from "./registry.js";
import type { Classification, LogRecord } from "./types.js";

export interface ClassifyOptions {
  registry?: Registry;
  rdns?: RdnsResults;
  /** Locally saved Web Bot Auth key directories, for cryptographic verification. */
  keys?: KeyDirectories;
}

/**
 * Rule-based classification of a single request: Web Bot Auth → declared User-Agent token (with IP
 * verification) → generic bot patterns. Browser-looking requests come back as "human" with
 * method "default"; session-level heuristics (classifySession) may then upgrade them to an agent browser.
 */
export function classifyRequest(rec: LogRecord, opts: ClassifyOptions = {}): Classification {
  const reg = opts.registry ?? defaultRegistry();
  const ua = rec.userAgent ?? "";

  const wba = checkWebBotAuth({ method: rec.method, host: rec.host, path: rec.path, headers: rec.headers, time: Date.parse(rec.time) }, opts.keys);
  if (wba.present && wba.agent) {
    const bot = reg.matchSignatureAgent(wba.agent);
    const ok = wba.problems.length === 0;
    if (wba.verified === false)
      return {
        class: "unknown_bot",
        confidence: 0.9,
        verification: "spoofed",
        claimed: bot?.name ?? wba.agent,
        method: "web-bot-auth",
        reasons: [{ signal: "wba-invalid", detail: `Web Bot Auth signature from ${wba.agent} failed: ${wba.problems.join("; ")}` }],
      };
    if (bot)
      return {
        class: bot.class,
        confidence: wba.verified ? 0.99 : ok ? 0.9 : 0.7,
        botId: bot.id,
        botName: bot.name,
        vendor: bot.vendor,
        verification: wba.verified ? "verified" : ok ? "signed" : "unverifiable",
        method: "web-bot-auth",
        reasons: [
          {
            signal: "web-bot-auth",
            detail: wba.verified
              ? `Web Bot Auth signature from ${wba.agent} verified (keyid ${wba.keyid})`
              : `Signed with Web Bot Auth as ${wba.agent}${ok ? " (well-formed; no key directory supplied to check the signature)" : `, but: ${wba.problems.join("; ")}`}`,
          },
        ],
      };
    // A signed agent we do not know yet.
    const browserish = /Mozilla\/5\.0/.test(ua) && !reg.genericBot(ua);
    return {
      class: browserish ? "ai_agent_browser" : "unknown_bot",
      confidence: 0.7,
      verification: wba.verified ? "verified" : ok ? "signed" : "unverifiable",
      method: "web-bot-auth",
      reasons: [{ signal: "web-bot-auth", detail: `Signed with Web Bot Auth by ${wba.agent}, which is not in the registry yet` }],
    };
  }

  const m = reg.matchUserAgent(ua);
  if (m) {
    const v = verifyBotIp(m.bot, rec.ip, reg, opts.rdns);
    const tokenReason = { signal: "ua-token", detail: `User-Agent contains "${m.token}" (${m.bot.vendor} ${m.bot.name})` };
    if (v.verification === "spoofed")
      return {
        class: "unknown_bot",
        confidence: 0.95,
        verification: "spoofed",
        claimed: m.bot.name,
        method: "ua-token",
        reasons: [tokenReason, { signal: "ip-mismatch", detail: v.detail }],
      };
    return {
      class: m.bot.class,
      confidence: v.verification === "verified" ? 0.99 : 0.85,
      botId: m.bot.id,
      botName: m.bot.name,
      vendor: m.bot.vendor,
      verification: v.verification,
      method: "ua-token",
      reasons: [tokenReason, { signal: v.verification === "verified" ? "ip-verified" : "ip-unverifiable", detail: v.detail }],
    };
  }

  const g = reg.genericBot(ua);
  if (g)
    return {
      class: "unknown_bot",
      confidence: 0.85,
      verification: "n/a",
      method: "generic-bot",
      reasons: [{ signal: "generic-bot", detail: g === "empty User-Agent" ? "empty User-Agent" : `User-Agent matches automation pattern /${g}/` }],
    };

  return { class: "human", confidence: 0.6, verification: "n/a", method: "default", reasons: [{ signal: "browser-ua", detail: "ordinary browser User-Agent" }] };
}

/** Turns heuristics into the final classification for a browser-looking session. */
export function classifyBrowserSession(features: SessionFeatures, opts: ClassifyOptions = {}): Classification {
  const reg = opts.registry ?? defaultRegistry();
  const { probability, reasons } = scoreAgentBrowser(features, reg);
  if (probability >= AGENT_THRESHOLD)
    return { class: "ai_agent_browser", confidence: probability, verification: "n/a", agentProbability: probability, method: "heuristics", reasons };
  const note =
    probability >= POSSIBLE_THRESHOLD
      ? [{ signal: "possible-agent", detail: `agent-browser probability ${Math.round(probability * 100)}% is below the ${AGENT_THRESHOLD * 100}% threshold; counted as human` }]
      : [];
  return {
    class: "human",
    confidence: Math.round((1 - probability) * 100) / 100,
    verification: "n/a",
    agentProbability: probability,
    method: reasons.length ? "heuristics" : "default",
    reasons: [...reasons, ...note, ...(reasons.length ? [] : [{ signal: "browser-ua", detail: "ordinary browser User-Agent, no automation signals" }])],
  };
}
