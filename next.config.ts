import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.convex.cloud" },
      { protocol: "https", hostname: "**.convex.site" },
      { protocol: "http", hostname: "127.0.0.1", port: "3210" },
    ],
  },
  // Old route names keep working (bookmarks, emails, search results).
  async redirects() {
    return [
      { source: "/discover", destination: "/profiles", permanent: true },
      { source: "/account/unlocked", destination: "/dashboard/unlocked-contacts", permanent: true },
      { source: "/account", destination: "/dashboard", permanent: true },
      { source: "/account/:path*", destination: "/dashboard/:path*", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), web-share=(), display-capture=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
