/** Minimal IPv4/IPv6 CIDR matching (no dependencies). Ranges are kept sorted for binary search. */

export function parseIPv4(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

export function parseIPv6(ip: string): bigint | null {
  let s = ip.toLowerCase();
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  if (!s.includes(":")) return null;
  // IPv4-mapped tail, e.g. ::ffff:1.2.3.4
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (v4) {
    const n = parseIPv4(v4[1]);
    if (n == null) return null;
    s = s.slice(0, -v4[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  let out = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    out = (out << 16n) + BigInt(parseInt(g, 16));
  }
  return out;
}

/** IPv4-mapped IPv6 (::ffff:a.b.c.d) is treated as IPv4. */
export function normaliseIp(ip: string): { v: 4; n: number } | { v: 6; n: bigint } | null {
  const t = ip.trim();
  const v4 = parseIPv4(t);
  if (v4 != null) return { v: 4, n: v4 };
  const v6 = parseIPv6(t);
  if (v6 == null) return null;
  if (v6 >> 32n === 0xffffn) return { v: 4, n: Number(v6 & 0xffffffffn) };
  return { v: 6, n: v6 };
}

export function isIp(ip: string): boolean {
  return normaliseIp(ip) != null;
}

interface Range<T> {
  lo: T;
  hi: T;
  cidr: string;
}

function search<T extends number | bigint>(ranges: Range<T>[], n: T): string | null {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = ranges[mid];
    if (n < r.lo) hi = mid - 1;
    else if (n > r.hi) lo = mid + 1;
    else return r.cidr;
  }
  // Ranges may nest; fall back to a linear scan of earlier ranges that could still contain n.
  for (let i = Math.min(lo, ranges.length) - 1; i >= 0; i--) if (ranges[i].lo <= n && n <= ranges[i].hi) return ranges[i].cidr;
  return null;
}

export class CidrSet {
  private v4: Range<number>[] = [];
  private v6: Range<bigint>[] = [];
  readonly size: number;

  constructor(cidrs: Iterable<string>) {
    let size = 0;
    for (const cidr of cidrs) {
      const [addr, lenStr] = cidr.trim().split("/");
      const ip = normaliseIp(addr);
      if (!ip) continue;
      if (ip.v === 4) {
        const len = lenStr == null ? 32 : Number(lenStr) - (addr.includes(":") ? 96 : 0);
        if (!(len >= 0 && len <= 32)) continue;
        const mask = len === 0 ? 0 : (0xffffffff << (32 - len)) >>> 0;
        const lo = (ip.n & mask) >>> 0;
        this.v4.push({ lo, hi: (lo + (2 ** (32 - len) - 1)) >>> 0, cidr });
      } else {
        const len = lenStr == null ? 128 : Number(lenStr);
        if (!(len >= 0 && len <= 128)) continue;
        const host = (1n << BigInt(128 - len)) - 1n;
        const lo = ip.n & ~host & ((1n << 128n) - 1n);
        this.v6.push({ lo, hi: lo | host, cidr });
      }
      size++;
    }
    this.v4.sort((a, b) => a.lo - b.lo || b.hi - a.hi);
    this.v6.sort((a, b) => (a.lo < b.lo ? -1 : a.lo > b.lo ? 1 : 0));
    this.size = size;
  }

  /** The matching CIDR, or null. Unparseable IPs (e.g. hashed) never match. */
  match(ip: string): string | null {
    const n = normaliseIp(ip);
    if (!n) return null;
    return n.v === 4 ? search(this.v4, n.n) : search(this.v6, n.n);
  }

  has(ip: string): boolean {
    return this.match(ip) != null;
  }
}
