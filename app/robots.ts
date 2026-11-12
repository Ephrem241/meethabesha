import type { MetadataRoute } from "next";
import { siteConfig } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/dashboard", "/checkout", "/api", "/meeting"] }],
    sitemap: `${siteConfig.url}/sitemap.xml`,
  };
}
