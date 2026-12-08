import type { Metadata } from "next";

// What search engines and link previews read: one canonical address per page, an accurate title and description.
// AGENTLENS_SITE_URL is the public address of the site; the Pages workflow sets it, and the default is the live site.
export const SITE_URL = (process.env.AGENTLENS_SITE_URL || "https://robortdog.github.io/agentlens").replace(/\/+$/, "");
export const REPO_URL = "https://github.com/robortdog/agentlens";
export const SITE_NAME = "AgentLens";
export const SITE_TITLE = "AgentLens — AI agent-readiness scores for Singapore hotel and restaurant websites";
export const SITE_DESCRIPTION =
  "AgentLens is an open-source scanner and leaderboard that checks whether AI agents can reach live availability on Singapore hotel and restaurant websites: bot access, booking engine, readable facts. Free data as JSON and over MCP.";

/** Absolute address of a page, e.g. pageUrl("/research/"). Every page path ends with a slash (trailingSlash export). */
export const pageUrl = (pagePath = "/") => `${SITE_URL}${pagePath}`;

// Copied from docs/screenshots/leaderboard-light.png by scripts/build-search-files.mjs.
const OG_IMAGE = { url: `${SITE_URL}/og.png`, width: 1440, height: 1500, alt: "The AgentLens leaderboard of Singapore hotels and restaurants" };

/** Title, description, canonical address and link-preview tags for one page. `title` omitted = the home page. */
export function pageMeta({ title, description, path }: { title?: string; description: string; path: string }): Metadata {
  const url = pageUrl(path);
  const fullTitle = title ? `${title} · ${SITE_NAME}` : SITE_TITLE;
  return {
    ...(title ? { title } : {}),
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: SITE_NAME, locale: "en_SG", title: fullTitle, description, url, images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title: fullTitle, description, images: [OG_IMAGE.url] },
  };
}

/** For <script type="application/ld+json">: escapes "<" so data can never close the script tag. */
export const jsonLd = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
