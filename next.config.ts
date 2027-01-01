import path from "node:path";
import type { NextConfig } from "next";
import { siteConfig } from "./lib/site";

/**
 * Only this site's own signed image endpoint may be proxied by the image
 * optimizer, so it can't be used to fetch (or cache) images from anywhere
 * else. Profile photos are signed, face-blurred /api/h/img URLs, which
 * redirect to presigned Cloudflare R2 URLs.
 */
const siteHost = new URL(siteConfig.url).hostname;

/** Set by scripts/cf-build.mjs: this build runs on Cloudflare Workers, not Node. */
const cloudflare = process.env.DEPLOY_TARGET === "cloudflare";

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
  env: { DEPLOY_TARGET: cloudflare ? "cloudflare" : "" },
  // Bundled by the Cloudflare adapter, which picks the driver's Workers version.
  serverExternalPackages: ["postgres"],
  webpack: (config, { webpack }) => {
    if (cloudflare) {
      // sharp and the face models can't run in a Worker: use the blur container instead.
      config.plugins.push(
        new webpack.NormalModuleReplacementPlugin(/(^|\/)imaging\/engine$|^\.\/engine$/, path.resolve("lib/server/blur-remote.ts")),
      );
    }
    return config;
  },
  images: {
    // On Cloudflare photos load straight from R2. Their signed URLs change every hour, so each
    // one would count as a new billed image transformation.
    unoptimized: cloudflare,
    remotePatterns: [
      { protocol: "https", hostname: siteHost, pathname: "/api/h/img" },
      // /api/h/img redirects to presigned Cloudflare R2 URLs (convex/lib/r2.ts).
      { protocol: "https", hostname: "*.r2.cloudflarestorage.com" },
      { protocol: "http", hostname: "localhost", port: "3000", pathname: "/api/h/img" },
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
