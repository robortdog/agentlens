import "./no-network.js";
import test from "node:test";
import assert from "node:assert/strict";
import { CidrSet, normaliseIp, parseIPv4, parseIPv6 } from "../src/ip.js";

test("parses IPv4 and rejects junk", () => {
  assert.equal(parseIPv4("10.0.0.1"), 0x0a000001);
  assert.equal(parseIPv4("255.255.255.255"), 0xffffffff);
  assert.equal(parseIPv4("256.1.1.1"), null);
  assert.equal(parseIPv4("a3f9c2e1"), null);
});

test("parses IPv6 forms, including :: and IPv4-mapped", () => {
  assert.equal(parseIPv6("::1"), 1n);
  assert.equal(parseIPv6("2001:db8::"), 0x20010db8n << 96n);
  assert.equal(parseIPv6("2001:db8:0:0:0:0:0:1"), (0x20010db8n << 96n) + 1n);
  assert.equal(parseIPv6("1:2:3"), null);
  assert.deepEqual(normaliseIp("::ffff:192.0.2.1"), { v: 4, n: parseIPv4("192.0.2.1") });
});

test("CidrSet matches v4, v6, nested and single-address prefixes", () => {
  const s = new CidrSet(["192.0.2.0/24", "198.51.100.0/25", "198.51.100.64/26", "203.0.113.9/32", "2001:db8:1::/48", "2001:db8:ffff::1/128", "8.8.8.8"]);
  assert.equal(s.match("192.0.2.255"), "192.0.2.0/24");
  assert.equal(s.match("192.0.3.0"), null);
  assert.ok(s.has("198.51.100.70"));
  assert.ok(!s.has("198.51.100.200"));
  assert.ok(s.has("203.0.113.9"));
  assert.ok(!s.has("203.0.113.10"));
  assert.ok(s.has("2001:db8:1:abcd::5"));
  assert.ok(!s.has("2001:db8:2::5"));
  assert.ok(s.has("2001:db8:ffff::1"));
  assert.ok(s.has("::ffff:192.0.2.10"), "IPv4-mapped IPv6 matches the IPv4 range");
  assert.ok(s.has("8.8.8.8"), "bare address = /32");
  assert.ok(!s.has("hash:9f2c"), "hashed IPs never match");
});

test("CidrSet handles /0 and nested ranges", () => {
  const s = new CidrSet(["10.0.0.0/8", "10.1.0.0/16", "11.0.0.0/8"]);
  assert.ok(s.has("10.200.3.4"));
  assert.ok(s.has("10.1.200.4"));
  assert.ok(new CidrSet(["0.0.0.0/0"]).has("203.0.113.1"));
});
