import { AGENT_UA, BROWSER_UA, SCANNER_UA, SCANNER_VERSION, normalizeUrl, politeFetcher, realFetcher } from "./http.js";
import type { Fetcher } from "./http.js";
import { allowedForScanner, analyzeRobots } from "./checks/robots.js";
import { analyzeSchema } from "./checks/schema.js";
import { classifyBooking, pickReservationPage, scanPage } from "./checks/booking.js";
import type { PageScan } from "./checks/booking.js";
import { compareAccess, detectCdn, evaluateProbe } from "./checks/access.js";
import { isLlmsTxt, isMarkdownResponse, isSitemap } from "./checks/discovery.js";
import { scoreScan } from "./score.js";
import type { BookingResult, DiscoveryResult, FetchRecord, ScanResult } from "./types.js";

export interface ScanOptions {
  fetcher?: Fetcher;
  /** Max HTTP requests for one site (default 10). */
  budget?: number;
  /** Minimum delay between requests to the same site, ms (default 400; tests use 0). */
  delayMs?: number;
  venue?: ScanResult["venue"];
  now?: () => Date;
}

/**
 * Scans one venue website. Request plan (≤ 8 requests, all GET, nothing submitted):
 *   1. /robots.txt                    (scanner UA)
 *   2. homepage                       (desktop browser UA)    ┐ bot-access probe
 *   3. homepage                       (declared AI-agent UA)  ┘
 *   4. /llms.txt                      (scanner UA)
 *   5. homepage, Accept: text/markdown (scanner UA)
 *   6. sitemap (from robots or /sitemap.xml)
 *   7. one reservation page on the same site — only if robots.txt allows our crawler
 */
export async function scan(input: string, opts: ScanOptions = {}): Promise<ScanResult> {
  const fetcher = politeFetcher(opts.fetcher ?? realFetcher, opts.budget ?? 10, opts.delayMs ?? 400);
  const errors: string[] = [];
  const start = normalizeUrl(input);
  const origin = start.origin;

  // 1. robots.txt
  const robotsRes = await fetcher(`${origin}/robots.txt`, { userAgent: SCANNER_UA, accept: "text/plain,*/*" });
  const robotsText = robotsRes.status === 200 && !/^\s*</.test(robotsRes.body) ? robotsRes.body : null;
  if (robotsRes.error) errors.push(`robots.txt: ${robotsRes.error}`);

  // 2–3. homepage as browser and as declared AI agent
  const homeBrowser = await fetcher(start.toString(), { userAgent: BROWSER_UA });
  const homeAgent = await fetcher(start.toString(), { userAgent: AGENT_UA });
  const browserProbe = evaluateProbe("browser", BROWSER_UA, homeBrowser);
  const agentProbe = evaluateProbe("ai-agent", AGENT_UA, homeAgent);
  const access = compareAccess(browserProbe, agentProbe, detectCdn(homeBrowser.headers) ?? detectCdn(homeAgent.headers));

  // Prefer the content a browser sees; fall back to the agent's view.
  const usable = (r: FetchRecord, blocked: boolean) => !blocked && r.status >= 200 && r.status < 400;
  const home: FetchRecord | null = usable(homeBrowser, browserProbe.blocked) ? homeBrowser : usable(homeAgent, agentProbe.blocked) ? homeAgent : null;
  const finalUrl = home?.finalUrl ?? homeBrowser.finalUrl ?? start.toString();
  const finalOrigin = new URL(finalUrl).origin;
  if (!home) errors.push(`homepage: no usable HTML (browser ${homeBrowser.status || homeBrowser.error}, agent ${homeAgent.status || homeAgent.error}); content checks could not run`);

  // 4. llms.txt (on the final origin, which may differ after redirects)
  const llms = await fetcher(`${finalOrigin}/llms.txt`, { userAgent: SCANNER_UA, accept: "text/plain,text/markdown,*/*" });

  // 5. markdown negotiation
  const md = await fetcher(finalUrl, { userAgent: SCANNER_UA, accept: "text/markdown, text/plain;q=0.5" });

  // robots on the final origin if we were redirected cross-origin and the first had none
  let robots = robotsText;
  if (robots === null && finalOrigin !== origin) {
    const r2 = await fetcher(`${finalOrigin}/robots.txt`, { userAgent: SCANNER_UA, accept: "text/plain,*/*" });
    if (r2.status === 200 && !/^\s*</.test(r2.body)) robots = r2.body;
  }

  // 6. sitemap
  const sitemapsFromRobots = robots ? analyzeRobots(robots, 200).sitemaps : [];
  const sitemapUrl = sitemapsFromRobots[0] ?? `${finalOrigin}/sitemap.xml`;
  const sitemapRes = await fetcher(sitemapUrl, { userAgent: SCANNER_UA, accept: "application/xml,text/xml,*/*", maxBytes: 200_000 });

  const discovery: DiscoveryResult = {
    llmsTxt: { found: isLlmsTxt(llms), status: llms.status || null, bytes: isLlmsTxt(llms) ? llms.body.length : 0, url: `${finalOrigin}/llms.txt` },
    markdown: { supported: isMarkdownResponse(md), contentType: md.contentType },
    sitemap: {
      found: isSitemap(sitemapRes),
      url: isSitemap(sitemapRes) ? sitemapUrl : null,
      source: isSitemap(sitemapRes) ? (sitemapsFromRobots.length ? "robots" : "default") : null,
    },
  };

  // Booking: homepage + one reservation page
  const pages: PageScan[] = [];
  let reservationPage: BookingResult["reservationPage"] = { url: null, fetched: false, status: null };
  let reservationHtml = "";
  if (home) {
    const homeScan = scanPage(home.body, finalUrl);
    pages.push(homeScan);
    const resUrl = pickReservationPage(homeScan, finalUrl);
    if (resUrl) {
      const path = new URL(resUrl).pathname + new URL(resUrl).search;
      if (!allowedForScanner(robots, path)) {
        reservationPage = { url: resUrl, fetched: false, status: null, skippedReason: "disallowed by robots.txt" };
      } else {
        // 7. reservation page
        const res = await fetcher(resUrl, { userAgent: SCANNER_UA });
        reservationPage = { url: resUrl, fetched: res.status === 200, status: res.status || null };
        if (res.status === 200) {
          reservationHtml = res.body;
          pages.push(scanPage(res.body, res.finalUrl));
        } else if (res.error) {
          reservationPage.skippedReason = res.error;
        }
      }
    }
  }
  const booking = classifyBooking(pages, reservationPage, opts.venue?.type);

  // robots analysis also tests the discovered reservation page and any booking URLs on the venue's own host
  const finalHost = new URL(finalUrl).hostname;
  const sameHostUrls = [
    ...(reservationPage.url ? [reservationPage.url] : []),
    ...booking.engines.flatMap((e) => e.evidence.map((x) => x.value)),
  ].filter((u) => {
    try {
      return new URL(u).hostname === finalHost;
    } catch {
      return false;
    }
  });
  const extraPaths = Array.from(new Set(sameHostUrls.map((u) => new URL(u).pathname + new URL(u).search))).slice(0, 8);
  const robotsResult = analyzeRobots(robots, robotsRes.status || null, extraPaths);

  // schema.org: homepage first, reservation page as a fallback source
  let schema = analyzeSchema(home?.body ?? "");
  if (!schema.best && reservationHtml) {
    const s2 = analyzeSchema(reservationHtml);
    if (s2.best) schema = { ...s2, jsonLdBlocks: schema.jsonLdBlocks + s2.jsonLdBlocks };
  }

  const score = scoreScan({ robots: robotsResult, discovery, schema, booking, access });

  return {
    schemaVersion: 1,
    scanner: { name: "agentlens", version: SCANNER_VERSION, userAgent: SCANNER_UA },
    scannedAt: (opts.now?.() ?? new Date()).toISOString(),
    input,
    url: start.toString(),
    finalUrl,
    host: new URL(finalUrl).hostname,
    venue: opts.venue,
    requests: fetcher.count(),
    robots: robotsResult,
    discovery,
    schema,
    booking,
    access,
    score,
    errors,
  };
}
