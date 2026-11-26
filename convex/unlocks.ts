import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { canAccessPremium, canViewProfile, getAccess, getMemberAccess } from "./lib/access";
import { sessionChannel } from "./lib/channel";
import { getViewer, requirePermission, requireUser } from "./lib/permissions";
import { categoryOf, isPubliclyVisible } from "./lib/profiles";
import { getCreditsForSubscription } from "./lib/subscriptions";
import { bumpStat } from "./lib/telegram/stats";
import { contactIsShareable, contactView, findUnlock, getContactRow, performUnlock, unlockHistory } from "./lib/unlock";
import { accountLabel } from "./lib/username";

/**
 * Contact unlocking. The rules live in `lib/unlock.ts` (`performUnlock`), shared
 * with the Telegram bot and Mini App so every platform spends the same credits.
 */

export const unlock = mutation({
  args: { profileId: v.id("profiles") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    // Website or Mini App, decided from the session on the server.
    const source = await sessionChannel(ctx);
    const res = await performUnlock(ctx, user, args.profileId, source);
    if (source === "telegram_miniapp" && !res.alreadyUnlocked) await bumpStat(ctx, "unlocks_miniapp");
    return res;
  },
});

/** Everything the profile page needs to render the unlock section. */
export const statusForProfile = query({
  args: { profileId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx);
    const profileId = ctx.db.normalizeId("profiles", args.profileId);
    if (!profileId) return null;
    const profile = await ctx.db.get(profileId);
    if (!isPubliclyVisible(profile)) return null;
    if (!(await canViewProfile(ctx, await getAccess(ctx, viewer), profile))) return null;
    const contact = await getContactRow(ctx, profileId);
    const shareable = contactIsShareable(contact);
    const category = categoryOf(profile);
    if (!viewer) {
      return { signedIn: false as const, contactAvailable: shareable, category };
    }
    const member = await getMemberAccess(ctx, viewer);
    const covered = canAccessPremium(member, profile);
    const unlockRow = await findUnlock(ctx, viewer._id, profileId);
    const credits = member.subscription ? await getCreditsForSubscription(ctx, member.subscription._id) : null;
    const favorite = await ctx.db
      .query("favorites")
      .withIndex("by_user_profile", (q) => q.eq("userId", viewer._id).eq("profileId", profileId))
      .first();
    const blocked = await ctx.db
      .query("blocks")
      .withIndex("by_user_profile", (q) => q.eq("userId", viewer._id).eq("profileId", profileId))
      .first();
    return {
      signedIn: true as const,
      contactAvailable: shareable,
      category,
      // Whether the viewer's current membership covers this profile's category.
      covered,
      requiredTier: covered ? null : category,
      unlocked: !!unlockRow,
      unlockedAt: unlockRow?.unlockedAt ?? null,
      // Contact details only for an existing unlock, with consent still valid,
      // while the viewer's current membership covers the profile.
      contact: unlockRow && shareable && covered ? contactView(contact) : null,
      isFavorite: !!favorite,
      isBlocked: !!blocked,
      subscription: member.subscription
        ? {
            planName: member.subscription.planName,
            tier: member.tier,
            currentPeriodEnd: member.subscription.currentPeriodEnd,
            remainingCredits: credits?.remainingCredits ?? 0,
            totalCredits: credits?.totalCredits ?? 0,
          }
        : null,
    };
  },
});

/**
 * The member's unlock history. Every unlock stays listed; contact details are
 * included only while the current membership covers the profile.
 */
export const myUnlocks = query({
  args: {},
  handler: async (ctx) => await unlockHistory(ctx, await requireUser(ctx)),
});

// Unlocks scanned for the per-profile report (newest first).
const BY_PROFILE_SCAN = 5000;

/**
 * How many contact unlocks each profile has received, most unlocked first,
 * with the split by platform. Counts the most recent BY_PROFILE_SCAN unlocks;
 * `truncated` says when there were more.
 */
export const adminByProfile = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "unlocks.read");
    const rows = await ctx.db.query("contactUnlocks").withIndex("by_unlocked").order("desc").take(BY_PROFILE_SCAN + 1);
    const truncated = rows.length > BY_PROFILE_SCAN;
    const counts = new Map<Id<"profiles">, { unlocks: number; lastUnlockedAt: number; web: number; telegram_bot: number; telegram_miniapp: number }>();
    for (const u of rows.slice(0, BY_PROFILE_SCAN)) {
      const c = counts.get(u.profileId) ?? { unlocks: 0, lastUnlockedAt: u.unlockedAt, web: 0, telegram_bot: 0, telegram_miniapp: 0 };
      c.unlocks += 1;
      c.lastUnlockedAt = Math.max(c.lastUnlockedAt, u.unlockedAt);
      c[u.source ?? "web"] += 1;
      counts.set(u.profileId, c);
    }
    const profiles = await Promise.all(
      [...counts.entries()].map(async ([profileId, c]) => {
        const p = await ctx.db.get(profileId);
        return {
          profileId,
          profileName: p?.displayName ?? "(deleted profile)",
          category: p ? categoryOf(p) : null,
          ...c,
        };
      }),
    );
    profiles.sort((a, b) => b.unlocks - a.unlocks || b.lastUnlockedAt - a.lastUnlockedAt);
    return { profiles, truncated, total: Math.min(rows.length, BY_PROFILE_SCAN) };
  },
});

export const adminList = query({
  args: { userId: v.optional(v.id("users")) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "unlocks.read");
    const rows = args.userId
      ? await ctx.db.query("contactUnlocks").withIndex("by_user", (q) => q.eq("userId", args.userId!)).order("desc").take(300)
      : await ctx.db.query("contactUnlocks").withIndex("by_unlocked").order("desc").take(300);
    return await Promise.all(
      rows.map(async (u) => {
        const [user, p, sub] = await Promise.all([ctx.db.get(u.userId), ctx.db.get(u.profileId), ctx.db.get(u.subscriptionId)]);
        return {
          _id: u._id,
          unlockedAt: u.unlockedAt,
          userId: u.userId,
          customerEmail: accountLabel(user),
          profileId: u.profileId,
          profileName: p?.displayName ?? "(deleted profile)",
          planName: sub?.planName ?? "—",
          membershipTierAtUnlock: u.membershipTierAtUnlock ?? sub?.tier ?? null,
          categoryAtUnlock: u.categoryAtUnlock ?? null,
          creditsUsed: u.creditsUsed,
          source: u.source ?? "web",
        };
      }),
    );
  },
});
