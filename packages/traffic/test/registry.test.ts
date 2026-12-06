import "./no-network.js";
import test from "node:test";
import assert from "node:assert/strict";
import { reg } from "./helpers.js";
import { TRAFFIC_CLASSES } from "../src/types.js";

test("every bot cites a source, has a valid class, and its IP lists exist in ip-ranges.json", () => {
  const sources = new Set(reg.file.sources.map((s) => s.id));
  for (const b of reg.bots) {
    assert.ok(sources.has(b.source), `${b.id}: unknown source ${b.source}`);
    assert.ok(TRAFFIC_CLASSES.includes(b.class), `${b.id}: bad class ${b.class}`);
    for (const l of b.ipLists ?? []) assert.ok(reg.ipFile.lists[l], `${b.id}: ip list ${l} missing`);
  }
  for (const s of reg.file.sources) assert.match(s.url, /^https:\/\//);
});

test("IP lists are populated for the vendors that publish them", () => {
  for (const id of ["openai-gptbot", "openai-chatgpt-user", "anthropic-bots", "anthropic-sail-agent", "perplexity-user", "google-common", "google-user-agents"]) {
    assert.ok(reg.ipFile.lists[id].prefixes.length > 0, `${id} is empty — run npm run refresh`);
  }
});

test("User-Agent tokens: whole-word, case-insensitive, longest token wins", () => {
  assert.equal(reg.matchUserAgent("Mozilla/5.0 (compatible; Googlebot-Image/1.0)")?.token, "Googlebot-Image");
  assert.equal(reg.matchUserAgent("Mozilla/5.0 (compatible; googlebot/2.1)")?.bot.id, "googlebot");
  assert.equal(reg.matchUserAgent("Mozilla/5.0 ...; compatible; ChatGPT-User/1.0; +https://openai.com/bot")?.bot.id, "chatgpt-user");
  assert.equal(reg.matchUserAgent("Mozilla/5.0 Claude-SearchBot/1.0")?.bot.class, "ai_search_crawler");
  assert.equal(reg.matchUserAgent("Mozilla/5.0 NotClaudeBotX/1.0"), null, "no partial-word match");
  // Robots-only control tokens never appear as crawlers.
  assert.equal(reg.matchUserAgent("Google-Extended"), null);
});

test("AI referrers include path-scoped entries", () => {
  assert.equal(reg.aiReferrer("https://chatgpt.com/"), "ChatGPT");
  assert.equal(reg.aiReferrer("https://www.perplexity.ai/search/x"), "Perplexity");
  assert.equal(reg.aiReferrer("https://www.bing.com/search?q=hotel"), null, "plain Bing search is not Copilot");
  assert.equal(reg.aiReferrer("https://www.bing.com/chat?q=1"), "Copilot");
});

test("tests cannot reach the network", async () => {
  await assert.rejects(async () => fetch("https://example.com"), /not allowed/);
});

test("committed demo reports are labelled SYNTHETIC", async () => {
  const { readFileSync } = await import("node:fs");
  const dir = new URL("../../../data/traffic/", import.meta.url);
  const index = JSON.parse(readFileSync(new URL("index.json", dir), "utf8"));
  assert.equal(index.synthetic, true);
  for (const r of index.reports) {
    const rep = JSON.parse(readFileSync(new URL(r.file, dir), "utf8"));
    assert.equal(rep.meta.synthetic, true);
    assert.match(rep.meta.site, /SYNTHETIC/);
  }
});
