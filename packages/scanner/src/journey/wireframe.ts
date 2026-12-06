/**
 * Renders a simulated page as a labelled wireframe screenshot (offline, via Playwright's setContent — no network).
 * Used for replay journeys so the timeline has a frame per step; the frames are marked "reconstructed".
 */

import type { Browser } from "playwright";
import type { WireframeRenderer } from "./sim.js";
import type { PageState } from "./types.js";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function wireframeHtml(p: PageState, caption?: string): string {
  const host = (() => {
    try {
      return new URL(p.url).hostname;
    } catch {
      return p.url;
    }
  })();
  const els = p.elements
    .slice(0, 28)
    .map((e) => {
      const field = e.tag === "input" || e.tag === "select" || e.tag === "textarea";
      if (field) {
        const label = e.name || e.hints[0] || e.ref;
        return `<label class="f"><span>${esc(label)}</span><i>${esc(e.value ?? (e.options?.[0] ?? ""))}</i></label>`;
      }
      const cls = e.tag === "a" || e.role === "link" ? "l" : "b";
      return `<span class="${cls}">${esc(e.name || e.ref)}</span>`;
    })
    .join("");
  const paras = p.text
    .split(/(?<=[.!?])\s+|\n+/)
    .filter(Boolean)
    .slice(0, 14)
    .map((t) => `<p>${esc(t)}</p>`)
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box} body{margin:0;font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#eef0f3;color:#1d232b}
  .bar{display:flex;gap:10px;align-items:center;padding:10px 14px;background:#dfe3e8;border-bottom:1px solid #c9ced6}
  .dots i{display:inline-block;width:11px;height:11px;border-radius:50%;background:#c3c8cf;margin-right:5px}
  .url{flex:1;background:#fff;border-radius:6px;padding:6px 12px;color:#3d4652;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tag{font:600 11px/1 system-ui;letter-spacing:.06em;text-transform:uppercase;color:#7a4b00;background:#ffe7b3;border-radius:4px;padding:5px 7px}
  main{padding:22px 28px}
  h1{font-size:22px;margin:0 0 4px} .host{color:#69717c;font-size:13px;margin-bottom:14px}
  .cap{background:#1d232b;color:#fff;border-radius:8px;padding:10px 14px;margin:0 0 16px;font-size:14px}
  .els{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}
  .b{background:#1f5fbf;color:#fff;border-radius:6px;padding:7px 12px;font-size:13px}
  .l{color:#1f5fbf;text-decoration:underline;padding:7px 4px;font-size:13px}
  .f{display:flex;flex-direction:column;background:#fff;border:1px solid #c9ced6;border-radius:6px;padding:6px 10px;min-width:150px;font-size:12px;color:#69717c}
  .f i{font-style:normal;color:#1d232b;font-size:14px;min-height:18px}
  .txt{background:#fff;border:1px solid #d7dbe1;border-radius:8px;padding:12px 16px;columns:2;column-gap:28px}
  .txt p{margin:0 0 8px;break-inside:avoid}
  </style></head><body>
  <div class="bar"><span class="dots"><i></i><i></i><i></i></span><div class="url">${esc(p.url)}</div><span class="tag">Reconstructed replay</span></div>
  <main><h1>${esc(p.title)}</h1><div class="host">${esc(host)}${p.frames.length ? ` · iframe: ${esc(p.frames.map((f) => new URL(f).hostname).join(", "))}` : ""}${p.tabs > 1 ? ` · tab ${p.tabs}` : ""}</div>
  ${caption ? `<div class="cap">${esc(caption)}</div>` : ""}
  <div class="els">${els}</div><div class="txt">${paras}</div></main></body></html>`;
}

/** A renderer backed by one shared headless Chromium. Call close() when done. */
export async function createWireframeRenderer(): Promise<{ render: WireframeRenderer; close: () => Promise<void> }> {
  const { chromium } = await import("playwright");
  const browser: Browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 640 }, javaScriptEnabled: false });
  // Offline: nothing may leave the machine.
  await context.route("**/*", (r) => (r.request().url().startsWith("data:") ? r.fallback() : r.abort()));
  const page = await context.newPage();
  return {
    render: async (state, caption, file) => {
      await page.setContent(wireframeHtml(state, caption), { waitUntil: "domcontentloaded" });
      await page.screenshot({ path: file, type: "jpeg", quality: 60 });
      return true;
    },
    close: () => browser.close(),
  };
}
