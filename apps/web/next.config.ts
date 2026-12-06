import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  // GitHub Pages project sites live under /<repo>; set NEXT_PUBLIC_BASE_PATH=/agentlens there.
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
  turbopack: { root: path.join(__dirname, "..", "..") },
};

export default nextConfig;
