import { isIp } from "./ip.js";
import type { BotDef, Registry } from "./registry.js";
import type { Verification } from "./types.js";

/** Forward-confirmed reverse DNS results, keyed by IP (filled by resolveRdns, or by tests). */
export type RdnsResults = Map<string, { hostnames: string[]; forwardConfirmed: boolean }>;

export interface IpVerification {
  verification: Verification;
  detail: string;
}

/**
 * Checks a claimed bot against the vendor's published IP ranges, then (when results are supplied)
 * forward-confirmed reverse DNS. Never touches the network itself.
 */
export function verifyBotIp(bot: BotDef, ip: string, reg: Registry, rdns?: RdnsResults): IpVerification {
  if (!isIp(ip)) return { verification: "unverifiable", detail: "IP is hashed or missing, so it cannot be checked" };
  const lists = (bot.ipLists ?? []).map((id) => ({ id, set: reg.ipSet(id) })).filter((l) => l.set);
  for (const l of lists) {
    const cidr = l.set!.match(ip);
    if (cidr) return { verification: "verified", detail: `${ip} is in ${bot.vendor}'s published range ${cidr} (${l.id})` };
  }
  const r = rdns?.get(ip);
  if (bot.rdns?.length && r) {
    const host = r.hostnames.find((h) => bot.rdns!.some((s) => h === s || h.endsWith(`.${s}`)));
    if (host && r.forwardConfirmed) return { verification: "verified", detail: `reverse DNS ${host} (forward-confirmed)` };
    if (!lists.length) return { verification: "spoofed", detail: `reverse DNS ${r.hostnames[0] ?? "(none)"} is not under ${bot.rdns.join(" / ")}` };
  }
  if (lists.length) return { verification: "spoofed", detail: `${ip} is outside every range ${bot.vendor} publishes for ${bot.name}` };
  if (bot.rdns?.length) return { verification: "unverifiable", detail: `${bot.vendor} publishes reverse-DNS only; run with --rdns to check` };
  return { verification: "unverifiable", detail: `${bot.vendor} publishes no IP list for ${bot.name}` };
}

/** Optional, networked: reverse + forward DNS for the given IPs (CLI --rdns). Not used by tests. */
export async function resolveRdns(ips: string[], timeoutMs = 3000): Promise<RdnsResults> {
  const dns = await import("node:dns/promises");
  const out: RdnsResults = new Map();
  const withTimeout = <T>(p: Promise<T>) => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), timeoutMs))]);
  for (const ip of ips) {
    try {
      const hostnames = (await withTimeout(dns.reverse(ip))).map((h) => h.toLowerCase().replace(/\.$/, ""));
      let forwardConfirmed = false;
      for (const h of hostnames) {
        const addrs = await withTimeout(dns.lookup(h, { all: true })).catch(() => []);
        if (addrs.some((a) => a.address === ip)) forwardConfirmed = true;
      }
      out.set(ip, { hostnames, forwardConfirmed });
    } catch {
      out.set(ip, { hostnames: [], forwardConfirmed: false });
    }
  }
  return out;
}
