import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { Logo } from "@/components/Logo";
import { Nav } from "@/components/Nav";
import { ThemeToggle } from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: { default: "AgentLens — can AI agents book with you?", template: "%s · AgentLens" },
  description:
    "Agent-readiness leaderboard for Singapore hotels and restaurants: robots rules for AI agents, booking-engine detection, schema.org, bot-access probes.",
};

// Runs before paint: stored theme, or ?theme=dark|light (used for screenshots), else OS preference.
const THEME_SCRIPT = `(function(){try{var q=new URLSearchParams(location.search).get('theme');var t=q||localStorage.getItem('agentlens-theme');if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t;}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <header className="top">
          <div className="wrap">
            <Link href="/" className="brand">
              <Logo />
              AgentLens
            </Link>
            <Nav />
            <ThemeToggle />
          </div>
        </header>
        <main>{children}</main>
        <footer className="foot">
          <div className="wrap">
            <span>AgentLens · open-source agent-readiness scanner · MIT</span>
            <span>Read-only scans. No forms submitted, no personal data sent. 只读扫描，不提交任何表单。</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
