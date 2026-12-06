import "./no-network.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseClfTime, parseLog } from "../src/parsers/index.js";

const fx = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");

test("CLF timestamps convert to UTC", () => {
  assert.equal(parseClfTime("20/Nov/2026:10:00:05 +0800"), "2026-11-20T02:00:05.000Z");
  assert.equal(parseClfTime("garbage"), null);
});

test("nginx combined + key=value extras", () => {
  const { records, errors } = parseLog(fx("nginx.log"), "nginx");
  assert.equal(errors.length, 1, "the junk line is reported, not thrown");
  assert.equal(errors[0].line, 5);
  assert.equal(records.length, 4);
  const [a, b, , d] = records;
  assert.equal(a.ip, "198.51.100.7");
  assert.equal(a.path, "/rooms?x=1");
  assert.equal(a.status, 200);
  assert.equal(a.referer, "https://www.google.com/");
  assert.match(a.userAgent, /Chrome\/143/);
  assert.equal(a.host, "www.hotel.example");
  assert.equal(a.headers?.["accept-language"], "en-SG,en;q=0.9");
  assert.equal(a.headers?.["signature-agent"], undefined, "'-' extras are dropped");
  assert.equal(b.referer, undefined);
  assert.equal(b.userAgent, 'Agent "quoted" UA');
  assert.equal(d.headers?.["signature-agent"], 'sig1="https://chatgpt.com"');
});

test("apache combined (bytes '-', no extras)", () => {
  const { records, errors } = parseLog(fx("apache.log"), "apache");
  assert.equal(errors.length, 0);
  assert.equal(records.length, 2);
  assert.equal(records[0].bytes, undefined);
  assert.equal(records[1].method, "HEAD");
  assert.equal(records[0].time, "2026-11-20T02:00:00.000Z");
});

test("Cloudflare Logpush JSON: RFC 3339 / unix-nano timestamps, ASN and RequestHeaders", () => {
  const { records, errors } = parseLog(fx("cloudflare.ndjson"), "cloudflare-json");
  assert.equal(errors.length, 1);
  assert.equal(records.length, 2);
  assert.equal(records[0].asn, 16509);
  assert.equal(records[0].headers?.["accept-language"], "en-US");
  assert.equal(records[0].path, "/menu?lang=en");
  assert.equal(records[1].time, "2026-11-20T02:00:00.000Z", "unix nanoseconds");
});

test("Vercel log drain: JSON array or NDJSON, proxy.userAgent array, non-request lines skipped", () => {
  const arr = parseLog(fx("vercel.json"), "vercel");
  assert.equal(arr.records.length, 2);
  assert.equal(arr.records[0].userAgent, "Mozilla/5.0 (compatible; ChatGPT-User/1.0)");
  assert.equal(arr.records[0].path, "/rooms?page=1");
  assert.equal(arr.records[0].time, new Date(1795139200000).toISOString());
  const nd = parseLog((JSON.parse(fx("vercel.json")) as object[]).map((o) => JSON.stringify(o)).join("\n"), "vercel");
  assert.equal(nd.records.length, 2);
});
