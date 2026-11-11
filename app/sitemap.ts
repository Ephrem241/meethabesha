import type { MetadataRoute } from "next";
import { api } from "@/convex/_generated/api";
import { safeFetchQuery } from "@/lib/convex-server";
import { siteConfig } from "@/lib/site";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteConfig.url;
  const now = new Date();
  const staticRoutes = ["", "/profiles", "/plans", "/safety", "/privacy", "/terms", "/removal-request"].map((p) => ({
    url: `${base}${p}`,
    lastModified: now,
    changeFrequency: "weekly" as const,
    priority: p === "" ? 1 : 0.7,
  }));
  const profiles = (await safeFetchQuery(api.profiles.sitemapEntries, {})) ?? [];
  return [
    ...staticRoutes,
    ...profiles.map((p) => ({ url: `${base}/profiles/${p.id}`, lastModified: new Date(p.updatedAt), priority: 0.5 })),
  ];
}
