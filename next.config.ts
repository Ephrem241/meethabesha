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
    const common = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), web-share=(), display-capture=()" },
    ];
    return [
      // Everything except the Telegram Mini App refuses to be framed.
      { source: "/((?!tg$|tg/).*)", headers: [...common, { key: "X-Frame-Options", value: "DENY" }] },
      // The Mini App (/tg) is embedded by Telegram Web and Telegram Desktop, and by nothing else.
      {
        source: "/tg/:path*",
        headers: [...common, { key: "Content-Security-Policy", value: "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org" }],
      },
      {
        source: "/tg",
        headers: [...common, { key: "Content-Security-Policy", value: "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org" }],
      },
    ];
  },
};

export default nextConfig;
