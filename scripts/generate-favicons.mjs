// Regenerates the dashboard favicons from the Logo glyph (components/Logo.tsx).
// Usage: node scripts/generate-favicons.mjs   (from the repo root; uses the sharp copy Next installs)
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
// sharp is a dependency of next; resolve it from the web app.
const sharp = createRequire(path.join(root, "apps/web/package.json"))("sharp");
const app = path.join(root, "apps/web/app");
const glyph = (sw) => `<g transform="translate(12 12) scale(.74) translate(-12.2 -12.2)" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="10.5" cy="10.5" r="6.5" stroke-width="${sw}"/>
    <path d="M15.5 15.5 21 21" stroke-width="${sw}"/>
    <path d="M7.5 10.8l2 2 3.8-4" stroke-width="${sw - 0.2}"/>
  </g>`;
// Tab icon: brand-blue rounded tile with the Logo lens in white, so it reads on light and dark tab strips alike.
const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <rect width="24" height="24" rx="5.5" fill="#257de0"/>
  ${glyph(2.6)}
</svg>
`;
// Apple touch icon: full-bleed square (iOS applies its own mask; transparency would render black).
const appleSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <rect width="24" height="24" fill="#257de0"/>
  <g transform="translate(12 12) scale(.8) translate(-12 -12)">${glyph(2.2)}</g>
</svg>`;
fs.writeFileSync(path.join(app, "icon.svg"), iconSvg);
const png = (svg, n) => sharp(Buffer.from(svg), { density: 72 * n / 24 * 4 }).resize(n, n).png({ compressionLevel: 9 }).toBuffer();
{
  fs.writeFileSync(path.join(app, "icon.png"), await png(iconSvg, 32));
  fs.writeFileSync(path.join(app, "apple-icon.png"), await png(appleSvg, 180));
  // favicon.ico with PNG-encoded 16/32/48 entries (supported by every current browser).
  const sizes = [16, 32, 48], imgs = await Promise.all(sizes.map((n) => png(iconSvg, n)));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let off = head.length;
  sizes.forEach((n, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(n, e); head.writeUInt8(n, e + 1); head.writeUInt8(0, e + 2); head.writeUInt8(0, e + 3);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(imgs[i].length, e + 8); head.writeUInt32LE(off, e + 12);
    off += imgs[i].length;
  });
  fs.writeFileSync(path.join(app, "favicon.ico"), Buffer.concat([head, ...imgs]));
}
