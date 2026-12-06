#!/usr/bin/env node
// Reference collector for snippet/agentlens.js — run it yourself, next to your site.
//   node snippet/collector.mjs --port 8787 --out beacons.log
// Then: agentlens traffic beacons.log --format nginx
//
// Privacy: the client IP is replaced by HMAC-SHA256(salt, ip) truncated to 16 hex chars. The salt is
// random, lives only in memory and rotates every 24 h, so hashes cannot be joined across days or
// reversed later. Before hashing, the IP is checked against published cloud ranges and only the
// result (datacenter="aws" / "gcp") is kept. Nothing else about the visitor is stored: no cookies,
// no full Accept-Language (first tag only), Sec-CH-UA reduced to "present".
import { createHmac, randomBytes } from "node:crypto";
import { appendFile } from "node:fs/promises";
import http from "node:http";

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const PORT = Number(opt("--port", 8787));
const OUT = opt("--out", "beacons.log");
const PATH = opt("--path", "/_al/b");
const ROTATE_MS = 24 * 3600 * 1000;

let salt = randomBytes(32);
let saltAt = Date.now();
const hashIp = (ip) => {
  if (Date.now() - saltAt > ROTATE_MS) [salt, saltAt] = [randomBytes(32), Date.now()];
  return "h:" + createHmac("sha256", salt).update(ip).digest("hex").slice(0, 16);
};

// Optional: data-centre lookup from the AgentLens registry (npm run build first). Works without it.
let cloudList = () => null;
try {
  const { defaultRegistry } = await import("@agentlens/traffic");
  const reg = defaultRegistry();
  cloudList = (ip) => reg.cloudList(ip)?.replace(/^cloud-/, "") ?? null;
} catch {
  console.warn("@agentlens/traffic not built: datacenter flag disabled");
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const p2 = (n) => String(n).padStart(2, "0");
const clf = (d) => `${p2(d.getUTCDate())}/${MON[d.getUTCMonth()]}/${d.getUTCFullYear()}:${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())} +0000`;
const q = (s) => (s ? String(s).replace(/["\\n\r]/g, "") : "-");

http
  .createServer(async (req, res) => {
    const url = req.url ?? "/";
    if (!url.startsWith(PATH)) {
      res.writeHead(404).end();
      return;
    }
    // Behind a proxy, trust X-Forwarded-For only if you control the proxy.
    const ip = (opt("--trust-proxy") ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() : "") || req.socket.remoteAddress || "";
    const dc = cloudList(ip.replace(/^::ffff:/, ""));
    const lang = String(req.headers["accept-language"] ?? "").split(",")[0];
    const line = `${hashIp(ip)} - - [${clf(new Date())}] "GET ${url.slice(0, 2000)} HTTP/1.1" 204 0 "-" "${q(req.headers["user-agent"])}" accept_language="${q(lang)}" sec_ch_ua="${req.headers["sec-ch-ua"] ? "present" : "-"}" datacenter="${dc ?? "-"}"\n`;
    await appendFile(OUT, line);
    res.writeHead(204, { "cache-control": "no-store", "access-control-allow-origin": "*" }).end();
  })
  .listen(PORT, () => console.log(`AgentLens collector on :${PORT}${PATH} → ${OUT}`));
