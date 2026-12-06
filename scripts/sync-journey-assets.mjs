#!/usr/bin/env node
// Copies journey screenshots (data/journeys/<slug>/*.jpg) into apps/web/public/journeys so the static
// dashboard can serve them. Run automatically before `next dev` / `next build`.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "data", "journeys");
const dest = path.join(root, "apps", "web", "public", "journeys");
rmSync(dest, { recursive: true, force: true });
let n = 0;
if (existsSync(src)) {
  for (const d of readdirSync(src, { withFileTypes: true }).filter((e) => e.isDirectory())) {
    for (const f of readdirSync(path.join(src, d.name)).filter((f) => /\.(jpe?g|png)$/i.test(f))) {
      mkdirSync(path.join(dest, d.name), { recursive: true });
      cpSync(path.join(src, d.name, f), path.join(dest, d.name, f));
      n++;
    }
  }
}
console.log(`sync-journey-assets: ${n} screenshots → apps/web/public/journeys`);
