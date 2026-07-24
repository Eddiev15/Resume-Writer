import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["playwright", "cheerio", "pdf-parse"],
  // Allow Cloudflare quick tunnels (and similar) to load Next.js dev/HMR assets.
  allowedDevOrigins: [
    "*.trycloudflare.com",
    "*.loca.lt",
    "light-eels-agree.loca.lt",
    "enlarge-luxury-geo-lying.trycloudflare.com",
    "framed-poor-endif-mate.trycloudflare.com",
  ],
};

export default nextConfig;
