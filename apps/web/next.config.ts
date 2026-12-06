import type { NextConfig } from "next";
import path from "node:path";

// GitHub Pages project sites live under /<repo>. The Pages workflow sets NEXT_PUBLIC_BASE_PATH=/agentlens
// (from actions/configure-pages); local builds leave it unset and serve from "/".
const basePath = process.env.NEXT_PUBLIC_BASE_PATH?.replace(/\/$/, "") || undefined;

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  basePath,
  // basePath already prefixes /_next assets; set assetPrefix explicitly so it stays in step if basePath changes.
  assetPrefix: basePath,
  turbopack: { root: path.join(__dirname, "..", "..") },
};

export default nextConfig;
