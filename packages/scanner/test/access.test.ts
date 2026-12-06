import { test } from "node:test";
import assert from "node:assert/strict";
import { compareAccess, detectCdn, evaluateProbe } from "../src/checks/access.js";
import { isLlmsTxt, isMarkdownResponse, isSitemap } from "../src/checks/discovery.js";
import { fixture, record } from "./helpers.js";

const ok = record("https://x.example/", 200, "<html><body>Welcome</body></html>", { server: "cloudflare", "cf-ray": "abc" });

test("Cloudflare challenge for the agent only → agent-challenged", () => {
  const browser = evaluateProbe("browser", "b", ok);
  const agent = evaluateProbe("ai-agent", "a", record("https://x.example/", 403, fixture("cloudflare-challenge.html"), { "cf-mitigated": "challenge" }));
  assert.equal(agent.challenge, true);
  assert.equal(agent.vendor, "cloudflare");
  assert.equal(compareAccess(browser, agent, detectCdn(ok.headers)).verdict, "agent-challenged");
  assert.equal(detectCdn(ok.headers), "Cloudflare");
});

test("Akamai Access Denied for both → all-blocked", () => {
  const denied = record("https://x.example/", 403, fixture("akamai-denied.html"), { server: "AkamaiGHost" });
  const b = evaluateProbe("browser", "b", denied);
  const a = evaluateProbe("ai-agent", "a", denied);
  assert.deepEqual(a.markers, ["Akamai Access Denied"]);
  assert.equal(compareAccess(b, a, "Akamai").verdict, "all-blocked");
});

test("plain 403 for agent only → agent-blocked; network failure → unreachable", () => {
  const b = evaluateProbe("browser", "b", ok);
  const a = evaluateProbe("ai-agent", "a", record("https://x.example/", 403, "Forbidden"));
  assert.equal(compareAccess(b, a, null).verdict, "agent-blocked");
  const dead = { ...record("https://x.example/", 0, ""), error: "ENOTFOUND" };
  assert.equal(compareAccess(evaluateProbe("b", "b", dead), evaluateProbe("a", "a", dead), null).verdict, "unreachable");
});

test("same 200 for both → open", () => {
  assert.equal(compareAccess(evaluateProbe("b", "b", ok), evaluateProbe("a", "a", ok), null).verdict, "open");
});

test("discovery helpers reject HTML soft-404s", () => {
  assert.equal(isLlmsTxt(record("https://x/llms.txt", 200, fixture("llms.txt"))), true);
  assert.equal(isLlmsTxt(record("https://x/llms.txt", 200, "<!doctype html><html>404</html>")), false);
  assert.equal(isMarkdownResponse(record("https://x/", 200, "# Hi", { "content-type": "text/markdown" })), true);
  assert.equal(isMarkdownResponse(record("https://x/", 200, "<html></html>")), false);
  assert.equal(isSitemap(record("https://x/sitemap.xml", 200, fixture("sitemap.xml"))), true);
  assert.equal(isSitemap(record("https://x/sitemap.xml", 200, "<!doctype html><html></html>")), false);
});

test("timeouts on both probes count as a silent block, not unreachable", () => {
  const slow = { ...record("https://x.example/", 0, ""), error: "timeout" };
  const b = evaluateProbe("browser", "b", slow);
  assert.ok(b.markers[0].startsWith("no response"));
  assert.equal(compareAccess(b, evaluateProbe("a", "a", slow), null).verdict, "all-blocked");
});
