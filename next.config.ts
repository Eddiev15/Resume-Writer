import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["playwright", "cheerio", "pdf-parse"],
};

export default nextConfig;
