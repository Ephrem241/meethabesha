import type { Metadata } from "next";
import { siteConfig } from "./site";

/**
 * Consistent metadata for a public page: title, description, canonical URL,
 * and matching Open Graph / Twitter tags (so shared links preview the page
 * itself, not the generic site card). The Open Graph image comes from
 * app/opengraph-image.tsx unless a page sets its own.
 */
export function pageMetadata({
  title,
  description,
  path,
  absoluteTitle,
}: {
  title: string;
  description: string;
  path: string;
  /** Use the title as-is instead of "Title · Site name". */
  absoluteTitle?: boolean;
}): Metadata {
  const full = absoluteTitle ? title : `${title} · ${siteConfig.name}`;
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: siteConfig.name, locale: "en_US", url: path, title: full, description },
    twitter: { card: "summary_large_image", title: full, description },
  };
}
