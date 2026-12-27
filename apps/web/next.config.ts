import type { NextConfig } from "next";

const apiInternalUrl = process.env["API_INTERNAL_URL"] ?? "http://127.0.0.1:4000";

const nextConfig: NextConfig = {
  ...(process.env["NEXT_STANDALONE"] === "true" ? { output: "standalone" as const } : {}),
  transpilePackages: [
    "@plantivo/ui",
    "@plantivo/api-client",
    "@plantivo/contracts",
    "@plantivo/validation",
    "@plantivo/config",
  ],
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${apiInternalUrl}/api/v1/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source:
          "/(dashboard|workspace.*|tasks.*|calendar.*|favorites|notifications|activity|profile|help|settings.*|select-.*|auth/.*)",
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-store, no-cache, must-revalidate",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
