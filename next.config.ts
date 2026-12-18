import type { NextConfig } from "next";
import { convexUrl } from "./lib/site";

/**
 * Only this deployment's own Convex hosts may be proxied by the image
 * optimizer, so it can't be used to fetch (or cache) images from anywhere
 * else. Profile photos are signed, face-blurred /img URLs on <name>.convex.site.
 */
const convexHost = new URL(convexUrl).hostname; // <name>.convex.cloud
const convexSiteHost = convexHost.replace(/\.convex\.cloud$/, ".convex.site");

const noCache = [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }];

/**
 * The profile owner's private meeting response page. Its link carries a secret
 * token, so: never cached, never indexed, no referrer sent anywhere, not framed.
 */
const ownerResponseHeaders = [
  { key: "Cache-Control", value: "private, no-store, max-age=0" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: convexHost },
      { protocol: "https", hostname: convexSiteHost },
      // /img redirects copied photos to presigned Cloudflare R2 URLs (convex/lib/r2.ts).
      { protocol: "https", hostname: "*.r2.cloudflarestorage.com" },
      { protocol: "http", hostname: "127.0.0.1", port: "3210" },
      { protocol: "http", hostname: "127.0.0.1", port: "3211" },
    ],
  },
  // Old route names keep working (bookmarks, emails, search results).
  async redirects() {
    return [
      // One public address for search engines: the old vercel.app host redirects to the
      // custom domain. The Telegram Mini App (/tg) is left alone in case it still points here.
      {
        source: "/:path((?!tg$|tg/).*)",
        has: [{ type: "host", value: "habesha-hookup.vercel.app" }],
        destination: "https://www.meethabesha.com/:path",
        permanent: true,
      },
      { source: "/discover", destination: "/profiles", permanent: true },
      // The AI assistant was removed from the website and the Mini App.
      { source: "/assistant", destination: "/profiles", permanent: false },
      { source: "/tg/assistant", destination: "/tg/discover", permanent: false },
      { source: "/account/unlocked", destination: "/dashboard/unlocked-contacts", permanent: true },
      { source: "/account", destination: "/dashboard", permanent: true },
      { source: "/account/:path*", destination: "/dashboard/:path*", permanent: true },
    ];
  },
  // /meeting/respond/<token> is served by the static, token-free /meeting/respond page,
  // so the token never reaches server rendering, the HTML or the RSC payload.
  async rewrites() {
    return [{ source: "/meeting/respond/:token", destination: "/meeting/respond" }];
  },
  async headers() {
    const common = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), web-share=(), display-capture=()" },
    ];
    return [
      // The service worker and its version stamp are always revalidated, so updates reach installed apps.
      { source: "/sw.js", headers: [...noCache, { key: "Service-Worker-Allowed", value: "/" }, { key: "Content-Type", value: "application/javascript; charset=utf-8" }] },
      { source: "/sw-version.js", headers: noCache },
      // Everything except the Telegram Mini App refuses to be framed.
      { source: "/((?!tg$|tg/).*)", headers: [...common, { key: "X-Frame-Options", value: "DENY" }] },
      // Later entries win for the same header key, so these override the common Referrer-Policy.
      { source: "/meeting/respond", headers: ownerResponseHeaders },
      { source: "/meeting/respond/:token", headers: ownerResponseHeaders },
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
