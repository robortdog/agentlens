#!/usr/bin/env node
// Next 16 static export writes per-segment prefetch payloads as nested files
// (e.g. venue/odette/__next.venue/$d$slug/__PAGE__.txt), but the client router requests them flat
// (venue/odette/__next.venue.$d$slug.__PAGE__.txt). Static hosts like GitHub Pages have no rewrite
// layer, so those prefetches 404. Write a flat copy next to each nested file. Run after `next build`.
import { copyFileSync, existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "apps", "web", "out");
let n = 0;

function filesUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );
}

function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const full = path.join(dir, e.name);
    if (e.name.startsWith("__next.")) {
      for (const f of filesUnder(full).filter((f) => f.endsWith(".txt"))) {
        const flat = path.join(dir, path.relative(dir, f).split(path.sep).join("."));
        if (!existsSync(flat)) {
          copyFileSync(f, flat);
          n++;
        }
      }
    } else if (e.name !== "_next") {
      walk(full);
    }
  }
}

if (existsSync(out)) walk(out);
console.log(`flatten-rsc-segments: ${n} flat segment payloads written in apps/web/out`);
