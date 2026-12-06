import "./no-network.js";
import test from "node:test";
import assert from "node:assert/strict";
import { classifyRequest } from "../src/classify.js";
import { ipIn, rec, reg } from "./helpers.js";

const GPTBOT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.4; +https://openai.com/gptbot)";

test("GPTBot from OpenAI's published range is a verified AI training crawler", () => {
  const c = classifyRequest(rec({ userAgent: GPTBOT, ip: ipIn("openai-gptbot") }));
  assert.equal(c.class, "ai_training_crawler");
  assert.equal(c.verification, "verified");
  assert.equal(c.botId, "gptbot");
  assert.ok(c.confidence >= 0.99);
  assert.ok(c.reasons.some((r) => r.signal === "ip-verified"));
});

test("GPTBot User-Agent from a cloud VM is flagged as spoofed", () => {
  const c = classifyRequest(rec({ userAgent: GPTBOT, ip: ipIn("cloud-aws-ec2") }));
  assert.equal(c.class, "unknown_bot");
  assert.equal(c.verification, "spoofed");
  assert.equal(c.claimed, "GPTBot");
  assert.match(c.reasons.at(-1)!.detail, /outside every range OpenAI publishes/);
});

test("each AI class is reachable from its declared token", () => {
  const cases: [string, string, string][] = [
    ["Mozilla/5.0; compatible; OAI-SearchBot/1.4", "openai-searchbot", "ai_search_crawler"],
    ["Mozilla/5.0; compatible; ChatGPT-User/1.0", "openai-chatgpt-user", "ai_user_fetcher"],
    ["Mozilla/5.0 (compatible; Claude-User/1.0)", "anthropic-bots", "ai_user_fetcher"],
    ["Mozilla/5.0 (compatible; ClaudeBot/1.0)", "anthropic-bots", "ai_training_crawler"],
    ["Mozilla/5.0 (compatible; Perplexity-User/1.0)", "perplexity-user", "ai_user_fetcher"],
    ["Mozilla/5.0 (compatible; PerplexityBot/1.0)", "perplexity-bot", "ai_search_crawler"],
    ["Mozilla/5.0 (compatible; Googlebot/2.1)", "google-common", "search_crawler"],
    ["Mozilla/5.0 (compatible; bingbot/2.0)", "bing-bot", "search_crawler"],
    ["Mozilla/5.0 Chrome/143.0.0.0 Safari/537.36 Claude-Agent/1.0", "anthropic-sail-agent", "ai_agent_browser"],
    ["Mozilla/5.0 Chrome/143.0.0.0 (compatible; Google-Agent)", "google-user-agents", "ai_agent_browser"],
  ];
  for (const [ua, list, cls] of cases) {
    const c = classifyRequest(rec({ userAgent: ua, ip: ipIn(list) }));
    assert.equal(c.class, cls, ua);
    assert.equal(c.verification, "verified", ua);
  }
});

test("bots without a published IP list are unverifiable, not spoofed", () => {
  const c = classifyRequest(rec({ userAgent: "Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)", ip: "203.0.113.5" }));
  assert.equal(c.class, "ai_training_crawler");
  assert.equal(c.verification, "unverifiable");
  assert.ok(c.confidence < 0.99);
});

test("hashed IPs skip verification instead of being called spoofed", () => {
  const c = classifyRequest(rec({ userAgent: GPTBOT, ip: "h:3f9a1c0e" }));
  assert.equal(c.class, "ai_training_crawler");
  assert.equal(c.verification, "unverifiable");
});

test("reverse-DNS-only bots use supplied FCrDNS results (no network)", () => {
  const ua = "Mozilla/5.0 (compatible; YandexBot/3.0)";
  const ok = new Map([["198.51.100.20", { hostnames: ["spider-1.yandex.com"], forwardConfirmed: true }]]);
  const bad = new Map([["198.51.100.21", { hostnames: ["vm-21.example.net"], forwardConfirmed: true }]]);
  assert.equal(classifyRequest(rec({ userAgent: ua, ip: "198.51.100.20" }), { rdns: ok }).verification, "verified");
  assert.equal(classifyRequest(rec({ userAgent: ua, ip: "198.51.100.21" }), { rdns: bad }).verification, "spoofed");
  assert.equal(classifyRequest(rec({ userAgent: ua, ip: "198.51.100.22" })).verification, "unverifiable");
});

test("generic automation and empty User-Agents are unknown bots; HeadlessChrome is left to heuristics", () => {
  assert.equal(classifyRequest(rec({ userAgent: "python-requests/2.32.3" })).class, "unknown_bot");
  assert.equal(classifyRequest(rec({ userAgent: "curl/8.9.1" })).method, "generic-bot");
  assert.equal(classifyRequest(rec({ userAgent: "" })).class, "unknown_bot");
  const h = classifyRequest(rec({ userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/143.0.0.0 Safari/537.36" }));
  assert.equal(h.class, "human");
  assert.equal(h.method, "default", "decided later by session heuristics");
});

test("ordinary browsers default to human pending session heuristics", () => {
  const c = classifyRequest(rec({}));
  assert.equal(c.class, "human");
  assert.equal(c.method, "default");
  assert.ok(reg.bots.length > 25);
});
