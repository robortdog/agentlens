import type { AccessVerdict, BotAccessResult, FetchRecord, ProbeOutcome, ProtectionVendor } from "../types.js";

interface Marker {
  vendor: ProtectionVendor;
  label: string;
  test: (r: FetchRecord) => boolean;
  challenge: boolean;
}

const body = (r: FetchRecord) => r.body.slice(0, 200_000);

/** Signals of bot-protection challenges / blocks, per vendor. */
const MARKERS: Marker[] = [
  { vendor: "cloudflare", label: "cf-mitigated: challenge", challenge: true, test: (r) => r.headers["cf-mitigated"] === "challenge" },
  { vendor: "cloudflare", label: "Cloudflare challenge page", challenge: true, test: (r) => /challenge-platform|cf-chl-|cf_chl_opt|Just a moment\.\.\./i.test(body(r)) },
  { vendor: "cloudflare", label: "Cloudflare block page", challenge: false, test: (r) => /Attention Required! \| Cloudflare|cf-error-details|Sorry, you have been blocked/i.test(body(r)) },
  { vendor: "akamai", label: "Akamai Access Denied", challenge: false, test: (r) => /<title>Access Denied<\/title>[\s\S]*Reference(&#32;| )(&#35;|#)|errors(\.|&#46;)edgesuite/i.test(body(r)) },
  { vendor: "akamai", label: "Akamai Bot Manager", challenge: true, test: (r) => /_abck|ak_bmsc|bm-verify|sec-if-cpt/i.test(body(r)) && r.status >= 400 },
  { vendor: "imperva", label: "Imperva/Incapsula", challenge: true, test: (r) => /_Incapsula_Resource|Incapsula incident ID/i.test(body(r)) || (!!r.headers["x-iinfo"] && r.status >= 400) },
  { vendor: "perimeterx", label: "HUMAN/PerimeterX captcha", challenge: true, test: (r) => /px-captcha|_pxAppId|Press & Hold/i.test(body(r)) && r.status >= 400 },
  { vendor: "datadome", label: "DataDome", challenge: true, test: (r) => /captcha-delivery\.com|datadome/i.test(body(r)) && r.status >= 400 },
];

export function detectCdn(headers: Record<string, string>): string | null {
  const server = (headers["server"] ?? "").toLowerCase();
  if (headers["cf-ray"] || server.includes("cloudflare")) return "Cloudflare";
  if (server.includes("akamai") || headers["x-akamai-transformed"] || headers["akamai-grn"]) return "Akamai";
  if (headers["x-iinfo"] || headers["x-cdn"]?.toLowerCase().includes("imperva")) return "Imperva";
  if (headers["x-amz-cf-id"] || server.includes("cloudfront")) return "CloudFront";
  if (headers["x-served-by"]?.includes("cache-") || headers["x-fastly-request-id"]) return "Fastly";
  if (headers["x-vercel-id"]) return "Vercel";
  if (headers["x-nf-request-id"]) return "Netlify";
  if (server) return server.split("/")[0];
  return null;
}

export function evaluateProbe(label: string, userAgent: string, r: FetchRecord): ProbeOutcome {
  const hits = MARKERS.filter((m) => {
    try {
      return m.test(r);
    } catch {
      return false;
    }
  });
  const challenge = hits.some((h) => h.challenge);
  const blockedStatus = r.status === 0 || r.status === 401 || r.status === 403 || r.status === 429 || r.status >= 500;
  return {
    label,
    userAgent,
    status: r.status || null,
    blocked: blockedStatus || hits.length > 0,
    challenge,
    vendor: hits[0]?.vendor ?? null,
    markers: [...hits.map((h) => h.label), ...(r.error === "timeout" ? ["no response before timeout (possible silent bot block)"] : [])],
    bytes: r.body.length,
    error: r.error,
  };
}

export function compareAccess(browser: ProbeOutcome, agent: ProbeOutcome, cdn: string | null): BotAccessResult {
  let verdict: AccessVerdict;
  const dead = (p: ProbeOutcome) => p.status === null && p.error !== "timeout";
  if (dead(browser) && dead(agent)) verdict = "unreachable";
  else if (browser.blocked && agent.blocked) verdict = "all-blocked";
  else if (agent.blocked && agent.challenge) verdict = "agent-challenged";
  else if (agent.blocked) verdict = "agent-blocked";
  else verdict = "open";
  return { browser, agent, verdict, cdn };
}
