import "./no-network.js";
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { checkWebBotAuth, jwkThumbprint, parseSignatureAgent, parseSignatureInput, signatureBase, type KeyDirectories } from "../src/webbotauth.js";
import { classifyRequest } from "../src/classify.js";
import { rec } from "./helpers.js";

const NOW = Date.parse("2026-11-20T02:00:00Z");
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const jwk = publicKey.export({ format: "jwk" });
const kid = jwkThumbprint(jwk);
const KEYS: KeyDirectories = { "https://chatgpt.com": { keys: [jwk] } };

function signed(opts: { agent?: string; tag?: string; created?: number; expires?: number; components?: string; tamper?: boolean; host?: string } = {}) {
  const created = opts.created ?? Math.floor(NOW / 1000) - 10;
  const expires = opts.expires ?? created + 300;
  const sa = opts.agent ?? 'sig1="https://chatgpt.com"';
  const raw = `(${opts.components ?? '"@authority" "signature-agent"'});created=${created};expires=${expires};keyid="${kid}";alg="ed25519";tag="${opts.tag ?? "web-bot-auth"}"`;
  const input = parseSignatureInput(`sig1=${raw}`)[0];
  const base = signatureBase({ method: "GET", host: "www.hotel.example", path: "/rooms", headers: { "signature-agent": sa }, time: NOW }, input)!;
  const sig = sign(null, Buffer.from(opts.tamper ? base + "!" : base), privateKey).toString("base64");
  return { method: "GET", host: opts.host ?? "www.hotel.example", path: "/rooms", time: NOW, headers: { "signature-agent": sa, "signature-input": `sig1=${raw}`, signature: `sig1=:${sig}:` } };
}

test("parses Signature-Agent as a Dictionary or a legacy bare string", () => {
  assert.equal(parseSignatureAgent('sig1="https://chatgpt.com"'), "https://chatgpt.com");
  assert.equal(parseSignatureAgent('"https://agent.bot.goog"'), "https://agent.bot.goog");
  assert.equal(parseSignatureAgent('a="https://a.example", sig2="https://b.example"', "sig2"), "https://b.example");
});

test("parses Signature-Input components and parameters", () => {
  const [i] = parseSignatureInput('sig1=("@authority" "signature-agent";key="sig1");created=1700000000;expires=1700000300;keyid="abc";tag="web-bot-auth"');
  assert.deepEqual(i.components, ["@authority", "signature-agent"]);
  assert.equal(i.params.created, 1700000000);
  assert.equal(i.params.tag, "web-bot-auth");
  assert.deepEqual(i.componentKeys, { "signature-agent": "sig1" });
});

test("a Dictionary-member component (;key=) signs only that member's value", () => {
  const req = signed({ components: '"@authority" "signature-agent";key="sig1"' });
  const r = checkWebBotAuth(req, KEYS);
  assert.equal(r.verified, true, r.problems.join("; "));
  const base = signatureBase(req, parseSignatureInput(req.headers["signature-input"])[0])!;
  assert.match(base, /^"signature-agent";key="sig1": "https:\/\/chatgpt.com"$/m);
});

test("a valid Ed25519 signature verifies against the key directory", () => {
  const r = checkWebBotAuth(signed(), KEYS);
  assert.deepEqual(r.problems, []);
  assert.equal(r.verified, true);
  assert.equal(r.agent, "https://chatgpt.com");
});

test("without keys a well-formed signature is 'signed' (structure only)", () => {
  const r = checkWebBotAuth(signed());
  assert.equal(r.verified, null);
  assert.deepEqual(r.problems, []);
});

test("tampering, wrong host, expiry, wrong tag and missing coverage are all caught", () => {
  assert.equal(checkWebBotAuth(signed({ tamper: true }), KEYS).verified, false);
  assert.equal(checkWebBotAuth(signed({ host: "evil.example" }), KEYS).verified, false, "@authority is bound to the host");
  assert.ok(checkWebBotAuth(signed({ created: NOW / 1000 - 4000, expires: NOW / 1000 - 3600 })).problems.includes("signature expired"));
  assert.ok(checkWebBotAuth(signed({ tag: "other" })).problems.some((p) => p.includes("web-bot-auth")));
  assert.ok(checkWebBotAuth(signed({ components: '"@method"' })).problems.some((p) => p.includes("@authority")));
  assert.ok(checkWebBotAuth(signed({ expires: NOW / 1000 + 90000, created: NOW / 1000 - 10 })).problems.includes("validity window over 24 h"));
});

test("classifier: signed ChatGPT agent → agent browser; forged → spoofed unknown bot", () => {
  const ok = signed();
  const c = classifyRequest(rec({ host: ok.host, path: ok.path, headers: ok.headers, time: new Date(NOW).toISOString() }), { keys: KEYS });
  assert.equal(c.class, "ai_agent_browser");
  assert.equal(c.botId, "chatgpt-agent");
  assert.equal(c.verification, "verified");
  assert.equal(c.method, "web-bot-auth");
  const noKeys = classifyRequest(rec({ host: ok.host, path: ok.path, headers: ok.headers, time: new Date(NOW).toISOString() }));
  assert.equal(noKeys.verification, "signed");
  const bad = signed({ tamper: true });
  const f = classifyRequest(rec({ host: bad.host, path: bad.path, headers: bad.headers, time: new Date(NOW).toISOString() }), { keys: KEYS });
  assert.equal(f.class, "unknown_bot");
  assert.equal(f.verification, "spoofed");
});
