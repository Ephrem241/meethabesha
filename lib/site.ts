/** Production Convex deployment; overridden by NEXT_PUBLIC_CONVEX_URL (e.g. `npx convex dev` writes a dev URL to .env.local). */
export const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL || "https://wry-stingray-595.convex.cloud";

export const siteConfig = {
  name: process.env.NEXT_PUBLIC_SITE_NAME ?? "Habesha Hookup",
  tagline: "Meet Someone Worth Knowing",
  description:
    "Discover interesting people, explore verified profiles, and connect directly — privately and respectfully.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://habesha-hookup-nkgs.vercel.app",
};
