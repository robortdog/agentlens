#!/usr/bin/env node
// Tells IndexNow (Bing, Yandex, Seznam, Naver and others; not Google) that this site's pages changed.
// Run after a deploy. It reads the LIVE sitemap, so it can only ever submit this site's own published pages:
//   1. fetch <site>/sitemap.xml and <site>/<key>.txt from the live site
//   2. keep only addresses under <site>/
//   3. POST them to https://api.indexnow.org/indexnow
//
//   node scripts/indexnow-submit.mjs            submit
//   node scripts/indexnow-submit.mjs --dry-run  print what would be sent, send nothing
//
//   AGENTLENS_SITE_URL  public URL of the site (default https://robortdog.github.io/agentlens)
import { INDEXNOW_ENDPOINT, INDEXNOW_KEY, siteUrl } from "./search-config.mjs";

const site = siteUrl();
const dryRun = process.argv.includes("--dry-run");
const keyLocation = `${site}/${INDEXNOW_KEY}.txt`;

async function text(url) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`);
  return res.text();
}

const liveKey = (await text(keyLocation)).trim();
if (liveKey !== INDEXNOW_KEY) throw new Error(`${keyLocation} does not contain the expected key; not submitting`);

const sitemap = await text(`${site}/sitemap.xml`);
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)]
  .map((m) => m[1].replace(/&amp;/g, "&").trim())
  .filter((u) => u.startsWith(`${site}/`));
if (!urlList.length) throw new Error("the live sitemap lists no pages of this site; not submitting");

const body = { host: new URL(site).host, key: INDEXNOW_KEY, keyLocation, urlList };
console.log(`IndexNow: ${urlList.length} URLs → ${INDEXNOW_ENDPOINT}${dryRun ? " (dry run, nothing sent)" : ""}`);
for (const u of urlList) console.log(`  ${u}`);
if (dryRun) process.exit(0);

const res = await fetch(INDEXNOW_ENDPOINT, {
  method: "POST",
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify(body),
});
console.log(`IndexNow answered HTTP ${res.status} ${res.statusText}`);
// 200 = received, 202 = received and the key file is still being checked. Anything else is a failure.
if (res.status !== 200 && res.status !== 202) {
  console.error(await res.text());
  process.exit(1);
}
