import type { FetchRecord } from "../types.js";

const looksLikeHtml = (s: string) => /^\s*(<!doctype html|<html|<head|<body)/i.test(s);

/** llms.txt must be a plain-text/markdown document, not an HTML soft-404. */
export function isLlmsTxt(r: FetchRecord): boolean {
  if (r.status !== 200 || !r.body.trim()) return false;
  if (looksLikeHtml(r.body)) return false;
  const ct = (r.contentType ?? "").toLowerCase();
  return ct === "" || ct.includes("text/plain") || ct.includes("markdown") || ct.includes("octet-stream");
}

/** The server answered `Accept: text/markdown` with markdown rather than HTML. */
export function isMarkdownResponse(r: FetchRecord): boolean {
  if (r.status !== 200) return false;
  const ct = (r.contentType ?? "").toLowerCase();
  if (ct.includes("markdown")) return true;
  return ct.includes("text/plain") && !looksLikeHtml(r.body) && /^#\s|\n#{1,3}\s/.test(r.body);
}

export function isSitemap(r: FetchRecord): boolean {
  if (r.status !== 200) return false;
  return /<urlset|<sitemapindex/i.test(r.body.slice(0, 5000)) || /\.xml(\.gz)?$/i.test(new URL(r.finalUrl).pathname) && r.body.length > 0 && !looksLikeHtml(r.body);
}
