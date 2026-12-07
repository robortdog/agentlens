#!/usr/bin/env node
// Files for search engines, written into the finished static export (apps/web/out). Run after `next build`.
//   /sitemap.xml         every page that was actually exported, by its public address
//   /<key>.txt           the IndexNow key file (see scripts/indexnow-submit.mjs)
//   /og.png              the link-preview image named in each page's Open Graph tags
// There is no robots.txt on purpose: the site is a GitHub Pages project site under /agentlens/, and crawlers only
// read robots.txt at the root of the host (robortdog.github.io), which belongs to a different repository.
//
//   AGENTLENS_SITE_URL  public URL of the site (default https://robortdog.github.io/agentlens)
import { copyFileSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { INDEXNOW_KEY, siteUrl } from "./search-config.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "apps", "web", "out");
const site = siteUrl();

if (!existsSync(out)) {
  console.error(`build-search-files: ${out} does not exist; run the Next build first`);
  process.exit(1);
}

/** Page paths ("/", "/research/", …) for every exported index.html, skipping Next internals and the 404 page. */
function pages(dir, prefix = "/") {
  const found = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (e.name.startsWith("_") || e.name === "404") continue;
      found.push(...pages(path.join(dir, e.name), `${prefix}${e.name}/`));
    } else if (e.name === "index.html") {
      found.push(prefix);
    }
  }
  return found;
}

const depth = (p) => p.split("/").length;
const paths = pages(out).sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
const xml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((p) => `  <url><loc>${xml(`${site}${p}`)}</loc></url>`).join("\n")}
</urlset>
`;
writeFileSync(path.join(out, "sitemap.xml"), sitemap);
writeFileSync(path.join(out, `${INDEXNOW_KEY}.txt`), INDEXNOW_KEY);
copyFileSync(path.join(root, "docs", "screenshots", "leaderboard-light.png"), path.join(out, "og.png"));

console.log(`build-search-files: sitemap.xml (${paths.length} pages) + IndexNow key file + og.png → apps/web/out (site ${site})`);
