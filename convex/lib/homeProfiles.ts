import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { getSampleProfiles } from "./access";
import { isPubliclyVisible, publicPhotoUrls } from "./profiles";

/** The home page "Sample profiles" section is filled automatically up to this many (a 3 x 2 grid). */
export const HOME_PROFILE_LIMIT = 6;

/** Most profiles an admin may pick for the home page. Every pick is shown, even past HOME_PROFILE_LIMIT. */
export const HOME_PROFILE_MAX = 48;

/** `settings` key holding the admin-chosen home page profiles, in display order. */
export const HOME_PROFILES_KEY = "homeProfileIds";

/** The profile ids an admin picked for the home page, in order (empty = automatic). */
export async function getHomeProfileIds(ctx: QueryCtx): Promise<Id<"profiles">[]> {
  const row = await ctx.db.query("settings").withIndex("by_key", (q) => q.eq("key", HOME_PROFILES_KEY)).unique();
  if (!Array.isArray(row?.value)) return [];
  const ids: Id<"profiles">[] = [];
  for (const raw of row.value) {
    const id = typeof raw === "string" ? ctx.db.normalizeId("profiles", raw) : null;
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * The profiles in the home page "Sample profiles" section: the ones an admin
 * picked, all of them, in their order; then, while fewer than six are shown,
 * the free samples and other published profiles (pinned, then newest). Profiles that are not
 * published or have no ready face-blurred preview are skipped. Being listed
 * here does not make a profile viewable: its page keeps the normal access rules.
 */
export async function homeProfiles(ctx: QueryCtx) {
  const chosen = (await Promise.all((await getHomeProfileIds(ctx)).slice(0, HOME_PROFILE_MAX).map((id) => ctx.db.get(id)))).filter(
    (p): p is Doc<"profiles"> => !!p,
  );
  const samples = await getSampleProfiles(ctx);
  const others = await ctx.db
    .query("profiles")
    .withIndex("by_publication", (q) => q.eq("publicationStatus", "published"))
    .order("desc")
    .take(HOME_PROFILE_LIMIT * 4);
  const sampleIds = new Set<string>(samples.map((p) => p._id));
  const chosenIds = new Set<string>(chosen.map((p) => p._id));
  const seen = new Set<string>();
  const picked: { profile: Doc<"profiles">; photoUrl: string; isSample: boolean; isChosen: boolean }[] = [];
  for (const p of [...chosen, ...samples, ...others]) {
    if (!chosenIds.has(p._id) && picked.length >= HOME_PROFILE_LIMIT) break;
    if (seen.has(p._id) || !isPubliclyVisible(p)) continue;
    seen.add(p._id);
    const [photoUrl] = await publicPhotoUrls(ctx, p, 1);
    if (!photoUrl) continue;
    picked.push({ profile: p, photoUrl, isSample: sampleIds.has(p._id), isChosen: chosenIds.has(p._id) });
  }
  return picked;
}
