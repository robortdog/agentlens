"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", en: "Leaderboard", zh: "排行榜" },
  { href: "/journeys/", en: "Journeys", zh: "代理旅程" },
  { href: "/traffic/", en: "AI Traffic", zh: "AI 流量" },
  { href: "/research/", en: "Research", zh: "研究" },
  { href: "/methodology/", en: "Methodology", zh: "评分方法" },
];

export function Nav() {
  const path = usePathname() ?? "/";
  return (
    <nav className="nav" aria-label="Main">
      {LINKS.map((l) => {
        const active = l.href === "/" ? path === "/" || path.startsWith("/venue") : path.startsWith(l.href.replace(/\/$/, ""));
        return (
          <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined}>
            {l.en} <span className="zh">{l.zh}</span>
          </Link>
        );
      })}
    </nav>
  );
}
