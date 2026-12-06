#!/usr/bin/env node
// Refreshes data/ip-ranges.json from the IP lists vendors publish for their bots, plus two
// cloud-provider lists used by the agent-browser heuristics. Run by hand (needs internet):
//   npm run refresh -w @agentlens/traffic
// Tests and the CLI never call this; they read the committed, versioned data file.
// Every list is parsed generically (any string that looks like a CIDR prefix), so a vendor
// changing its JSON envelope does not break the refresh. A list that fails to download keeps
// its previous prefixes and is marked stale.
import { readFile, writeFile } from "node:fs/promises";

const OUT = new URL("../data/ip-ranges.json", import.meta.url);

/** id → { url, source (bots.json source id), kind } */
const LISTS = {
  "openai-gptbot": { url: "https://openai.com/gptbot.json", source: "openai" },
  "openai-searchbot": { url: "https://openai.com/searchbot.json", source: "openai" },
  "openai-chatgpt-user": { url: "https://openai.com/chatgpt-user.json", source: "openai" },
  "openai-adsbot": { url: "https://openai.com/adsbot.json", source: "openai" },
  "anthropic-bots": { url: "https://claude.com/crawling/bots.json", source: "anthropic" },
  "anthropic-sail-agent": { url: "https://claude.com/.well-known/sail", source: "anthropic-agent" },
  "perplexity-bot": { url: "https://www.perplexity.ai/perplexitybot.json", source: "perplexity" },
  "perplexity-user": { url: "https://www.perplexity.ai/perplexity-user.json", source: "perplexity" },
  "google-common": { url: "https://developers.google.com/static/crawling/ipranges/common-crawlers.json", source: "google-verify" },
  "google-special": { url: "https://developers.google.com/static/crawling/ipranges/special-crawlers.json", source: "google-verify" },
  "google-user-fetchers": { url: "https://developers.google.com/static/crawling/ipranges/user-triggered-fetchers.json", source: "google-verify" },
  "google-user-fetchers-google": { url: "https://developers.google.com/static/crawling/ipranges/user-triggered-fetchers-google.json", source: "google-verify" },
  "google-user-agents": { url: "https://developers.google.com/static/crawling/ipranges/user-triggered-agents.json", source: "google-user" },
  "bing-bot": { url: "https://www.bing.com/toolbox/bingbot.json", source: "bing" },
  "apple-bot": { url: "https://search.developer.apple.com/applebot.json", source: "apple" },
  "commoncrawl-ccbot": { url: "https://index.commoncrawl.org/ccbot.json", source: "commoncrawl" },
  "duckduckgo-assist": { url: "https://duckduckgo.com/duckassistbot.json", source: "duckduckgo" },
  // Cloud providers (agent-browser heuristic: "request comes from a datacenter, not a home ISP").
  "cloud-gcp": { url: "https://www.gstatic.com/ipranges/cloud.json", source: "gcp", kind: "cloud" },
  "cloud-aws-ec2": { url: "https://ip-ranges.amazonaws.com/ip-ranges.json", source: "aws", kind: "cloud", filter: (o) => o.service === "EC2" },
};

// A prefix, or a bare address (Anthropic's SAIL file lists single IPs) which becomes /32 or /128.
const CIDR = /^(?:\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?|[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?:\/\d{1,3})?)$/i;
const norm = (t) => (t.includes("/") ? t : t.includes(":") ? `${t}/128` : `${t}/32`).toLowerCase();

function collect(node, filter, out) {
  if (typeof node === "string") {
    if (CIDR.test(node.trim())) out.add(norm(node.trim()));
  } else if (Array.isArray(node)) {
    for (const n of node) collect(n, filter, out);
  } else if (node && typeof node === "object") {
    if (filter && ("ip_prefix" in node || "ipv6_prefix" in node) && !filter(node)) return;
    for (const v of Object.values(node)) collect(v, filter, out);
  }
}

function parse(text, filter) {
  const out = new Set();
  try {
    collect(JSON.parse(text), filter, out);
  } catch {
    // Not JSON (e.g. a plain-text list): take whitespace / comma separated tokens.
    for (const t of text.split(/[\s,"'[\]=]+/)) if (CIDR.test(t)) out.add(norm(t));
  }
  return [...out].sort();
}

let previous = { lists: {} };
try {
  previous = JSON.parse(await readFile(OUT, "utf8"));
} catch {
  /* first run */
}

const lists = {};
const today = new Date().toISOString().slice(0, 10);
for (const [id, def] of Object.entries(LISTS)) {
  try {
    const res = await fetch(def.url, { headers: { "user-agent": "AgentLens-refresh/0.1 (+https://github.com/robortdog/agentlens)" }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const prefixes = parse(await res.text(), def.filter);
    if (!prefixes.length) throw new Error("no CIDR prefixes found");
    lists[id] = { url: def.url, source: def.source, kind: def.kind ?? "bot", fetched: today, count: prefixes.length, prefixes };
    console.log(`✓ ${id.padEnd(30)} ${prefixes.length} prefixes`);
  } catch (e) {
    const prev = previous.lists?.[id];
    lists[id] = prev ? { ...prev, stale: true, error: String(e.message ?? e) } : { url: def.url, source: def.source, kind: def.kind ?? "bot", fetched: null, count: 0, prefixes: [], error: String(e.message ?? e) };
    console.warn(`✕ ${id.padEnd(30)} ${e.message ?? e}${prev ? " (kept previous list)" : ""}`);
  }
}

const doc = {
  $comment: "Generated by packages/traffic/scripts/refresh-bot-data.mjs — do not edit by hand. Prefix lists published by each vendor; see bots.json 'sources' for the documentation pages.",
  version: `${today}.1`,
  generated: today,
  lists,
};
// One prefix per line keeps diffs readable without bloating the file.
const json = JSON.stringify(doc, null, 2).replace(/\[\n\s+("[^"\n]+",?\n\s+)+"[^"\n]+"\n\s+\]/g, (m) => "[" + m.slice(1, -1).replace(/\n\s+/g, " ").trim() + "]");
await writeFile(OUT, json + "\n");
console.log(`\nWrote ${OUT.pathname}`);
