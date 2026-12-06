#!/usr/bin/env node
// Minimal static file server for the exported dashboard (no dependencies).
// Usage: node scripts/serve-static.mjs [dir=apps/web/out] [port=4321]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? "apps/web/out");
const port = Number(process.argv[3] ?? 4321);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".txt": "text/plain", ".woff2": "font/woff2" };

export function startServer(dir = root, p = port) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      let file = path.join(dir, decodeURIComponent(url.pathname));
      if (!file.startsWith(dir)) throw new Error("outside root");
      const s = await stat(file).catch(() => null);
      if (s?.isDirectory()) file = path.join(file, "index.html");
      else if (!s) file = (await stat(`${file}.html`).catch(() => null)) ? `${file}.html` : path.join(dir, "404.html");
      const body = await readFile(file);
      res.writeHead(file.endsWith("404.html") ? 404 : 200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  return new Promise((resolve) => server.listen(p, () => resolve(server)));
}

import { fileURLToPath } from "node:url";
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await startServer();
  console.log(`AgentLens dashboard: http://localhost:${port}/  (serving ${root})`);
}
