import "server-only";
import { unstable_cache } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { resolveSiteTexts, type SiteTexts } from "@/convex/lib/siteTexts";
import { tryFetchQuery } from "./convex-server";
import { siteConfig } from "./site";

/** Cache tag of every page that shows site texts. /api/rpc refreshes it after an admin saves one. */
export const SITE_TEXTS_TAG = "site-texts";

const load = unstable_cache(
  async () => {
    const saved = await tryFetchQuery(api.siteTexts.published, {});
    if (!saved.ok) throw new Error("Site texts are unavailable."); // a failure is never cached
    return saved.value;
  },
  ["site-texts"],
  { tags: [SITE_TEXTS_TAG], revalidate: 3600 },
);

/** The website texts with the admins' changes, or the original wording if the database can't be reached. */
export async function getSiteTexts(): Promise<SiteTexts> {
  try {
    return resolveSiteTexts(await load(), siteConfig.name);
  } catch (e) {
    unstable_rethrow(e);
    return resolveSiteTexts([], siteConfig.name);
  }
}
