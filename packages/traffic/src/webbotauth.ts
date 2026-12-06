/**
 * Web Bot Auth (draft-ietf-webbotauth-httpsig-protocol, built on RFC 9421 HTTP Message Signatures).
 * A signed request carries:
 *   Signature-Agent: sig1="https://chatgpt.com"            (Dictionary; legacy form is a bare "https://…" string)
 *   Signature-Input: sig1=("@authority" "signature-agent");created=…;expires=…;keyid="<JWK thumbprint>";alg="ed25519";tag="web-bot-auth"
 *   Signature:       sig1=:<base64>:
 * We check the structure always, and the Ed25519 signature when the agent's key directory
 * (/.well-known/http-message-signatures-directory, saved locally) is supplied. Logs rarely keep
 * these headers, so most sites will only see them via Cloudflare RequestHeaders or a custom log_format.
 */
import { createHash, createPublicKey, verify as cryptoVerify, type JsonWebKey } from "node:crypto";

export interface WebBotAuthResult {
  present: boolean;
  /** Signature-Agent origin, e.g. https://chatgpt.com */
  agent?: string;
  label?: string;
  keyid?: string;
  created?: number;
  expires?: number;
  components: string[];
  /** Structural problems (missing tag, expired, not covering @authority…). Empty = well-formed. */
  problems: string[];
  /** true = signature verified with a known key; false = checked and failed; null = no key to check with. */
  verified: boolean | null;
}

/** Key directories: Signature-Agent origin → JWKS ({ keys: [...] }). */
export type KeyDirectories = Record<string, { keys: JsonWebKey[] }>;

const lc = (h: Record<string, string> | undefined, k: string) => h?.[k] ?? h?.[k.toLowerCase()];

/** Parses `label=value, label2=value2` at top level (commas inside parens/quotes are kept). */
function splitDict(s: string): [string, string][] {
  const out: [string, string][] = [];
  let depth = 0;
  let quote = false;
  let cur = "";
  for (const ch of s) {
    // Byte sequences (:base64:) never contain commas, quotes or parens, so they need no special case.
    if (ch === '"') quote = !quote;
    else if (!quote && ch === "(") depth++;
    else if (!quote && ch === ")") depth--;
    if (ch === "," && !quote && depth === 0) {
      if (cur.trim()) out.push(member(cur));
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(member(cur));
  return out;
}

function member(s: string): [string, string] {
  const i = s.indexOf("=");
  return i < 0 ? [s.trim(), ""] : [s.slice(0, i).trim(), s.slice(i + 1).trim()];
}

/** Returns the Signature-Agent origin: Dictionary member (optionally by label) or legacy bare string. */
export function parseSignatureAgent(value: string, label?: string): string | undefined {
  const v = value.trim();
  if (v.startsWith('"')) return v.replace(/^"|"$/g, "");
  if (/^https?:\/\//i.test(v)) return v;
  const members = splitDict(v);
  const m = (label && members.find(([k]) => k === label)) || members[0];
  return m ? m[1].replace(/^"|"$/g, "") : undefined;
}

export interface SignatureInput {
  label: string;
  components: string[];
  /** `;key="…"` parameters on Dictionary-typed components. */
  componentKeys: Record<string, string>;
  params: Record<string, string | number>;
  /** The raw serialisation after `label=`, used verbatim as @signature-params. */
  raw: string;
}

export function parseSignatureInput(value: string): SignatureInput[] {
  return splitDict(value).map(([label, raw]) => {
    const inner = /^\(([^)]*)\)(.*)$/.exec(raw);
    const items = inner ? [...inner[1].matchAll(/"([^"]+)"((?:;[a-z0-9*_.-]+(?:=(?:"[^"]*"|[^\s;)"]+))?)*)/gi)] : [];
    const components = items.map((m) => m[1].toLowerCase());
    // Component parameters, e.g. "signature-agent";key="sig1" selects one Dictionary member.
    const componentKeys: Record<string, string> = {};
    for (const m of items) {
      const key = /;key="([^"]*)"/.exec(m[2] ?? "");
      if (key) componentKeys[m[1].toLowerCase()] = key[1];
    }
    const params: Record<string, string | number> = {};
    for (const p of (inner?.[2] ?? "").split(";").filter(Boolean)) {
      const [k, v = ""] = p.split("=");
      params[k.trim()] = /^"/.test(v) ? v.replace(/^"|"$/g, "") : Number(v);
    }
    return { label, components, componentKeys, params, raw };
  });
}

/** RFC 7638 JWK thumbprint (SHA-256, base64url) for OKP keys. */
export function jwkThumbprint(jwk: JsonWebKey): string {
  const canonical = jwk.kty === "OKP" ? JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x }) : JSON.stringify({ e: jwk.e, kty: jwk.kty, n: jwk.n });
  return createHash("sha256").update(canonical).digest("base64url");
}

export interface SignedRequest {
  method: string;
  host?: string;
  path: string;
  headers?: Record<string, string>;
  /** Request time (ms since epoch) for created/expires checks. */
  time: number;
}

/** Builds the RFC 9421 signature base for the covered components. */
export function signatureBase(req: SignedRequest, input: SignatureInput): string | null {
  const lines: string[] = [];
  for (const c of input.components) {
    let v: string | undefined;
    if (c === "@authority") v = req.host?.toLowerCase();
    else if (c === "@method") v = req.method.toUpperCase();
    else if (c === "@path") v = req.path.split("?")[0];
    else if (c === "@target-uri") v = req.host ? `https://${req.host.toLowerCase()}${req.path}` : undefined;
    else if (c === "@query") v = req.path.includes("?") ? `?${req.path.split("?")[1]}` : "?";
    else {
      v = lc(req.headers, c)?.trim();
      const key = input.componentKeys[c];
      if (v != null && key) {
        const member = splitDict(v).find(([k]) => k === key);
        v = member?.[1];
      }
    }
    if (v == null) return null;
    const keyParam = input.componentKeys[c] ? `;key="${input.componentKeys[c]}"` : "";
    lines.push(`"${c}"${keyParam}: ${v}`);
  }
  lines.push(`"@signature-params": ${input.raw}`);
  return lines.join("\n");
}

export function checkWebBotAuth(req: SignedRequest, keys?: KeyDirectories): WebBotAuthResult {
  const h = req.headers;
  const sa = lc(h, "signature-agent");
  const si = lc(h, "signature-input");
  const sig = lc(h, "signature");
  if (!sa && !si) return { present: false, components: [], problems: [], verified: null };
  const problems: string[] = [];
  const inputs = si ? parseSignatureInput(si) : [];
  const input = inputs.find((i) => i.params.tag === "web-bot-auth") ?? inputs[0];
  const agent = sa ? parseSignatureAgent(sa, input?.label) : undefined;
  if (!sa) problems.push("Signature-Input without Signature-Agent");
  else if (!agent || !/^https:\/\//i.test(agent)) problems.push("Signature-Agent is not an https URI");
  if (!input) problems.push("no Signature-Input");
  if (!sig) problems.push("no Signature header");
  const res: WebBotAuthResult = { present: true, agent, label: input?.label, components: input?.components ?? [], problems, verified: null };
  if (!input) return res;
  const { created, expires, keyid, tag } = input.params as { created?: number; expires?: number; keyid?: string; tag?: string };
  Object.assign(res, { created, expires, keyid });
  if (tag !== "web-bot-auth") problems.push('tag is not "web-bot-auth"');
  if (!keyid) problems.push("no keyid");
  if (!input.components.includes("@authority") && !input.components.includes("@target-uri")) problems.push("does not cover @authority or @target-uri");
  if (sa && !input.components.includes("signature-agent")) problems.push("does not cover signature-agent");
  const now = req.time / 1000;
  if (typeof created !== "number" || Number.isNaN(created)) problems.push("no created timestamp");
  else if (created > now + 60) problems.push("created is in the future");
  if (typeof expires !== "number" || Number.isNaN(expires)) problems.push("no expires timestamp");
  else {
    if (expires < now) problems.push("signature expired");
    if (typeof created === "number" && expires - created > 86400) problems.push("validity window over 24 h");
  }
  // Cryptographic check, only with a locally supplied key directory.
  const dir = agent ? keys?.[agent.replace(/\/+$/, "").toLowerCase()] ?? keys?.[agent] : undefined;
  if (dir && sig && keyid) {
    const jwk = dir.keys.find((k) => jwkThumbprint(k) === keyid || (k as { kid?: string }).kid === keyid);
    const sigMember = splitDict(sig).find(([k]) => k === input.label);
    const base = signatureBase(req, input);
    if (!jwk) problems.push("keyid not in the agent's key directory");
    else if (!sigMember || !base) problems.push("cannot rebuild the signature base");
    else {
      try {
        const bytes = Buffer.from(sigMember[1].replace(/^:|:$/g, ""), "base64");
        res.verified = cryptoVerify(null, Buffer.from(base), createPublicKey({ key: jwk, format: "jwk" }), bytes);
        if (!res.verified) problems.push("signature does not verify");
      } catch (e) {
        res.verified = false;
        problems.push(`verification error: ${(e as Error).message}`);
      }
    }
  }
  return res;
}
