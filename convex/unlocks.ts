import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { canAccessPremium, canViewProfile, getAccess, getMemberAccess, type Access } from "./lib/access";
import { logAudit } from "./lib/audit";
import { getViewer, requirePermission, requireUser } from "./lib/permissions";
import { categoryOf, isPubliclyVisible, publicPhotoUrls } from "./lib/profiles";
import { enforceRateLimit } from "./lib/rateLimit";
import { getCreditsForSubscription } from "./lib/subscriptions";
import { canAccessCategory, TIER_LABEL } from "./lib/tiers";

/**
 * Contact unlocking.
 *
 * Rules (enforced here, never in the UI):
 *  - An active membership is required, and its tier must cover the profile's
 *    category (VIP < VVIP < SUPER_VVIP, cumulative).
 *  - Each unique profile costs one credit, once per user, ever. Repeat requests
 *    are idempotent and never charge again.
 *  - Contact details are returned only while the member's current membership
 *    still covers the profile. Expired or downgraded members keep their unlock
 *    history, and get the details back (free) when they re-subscribe.
 *
 * `unlock` runs as a single serializable Convex transaction: the duplicate
 * check, credit check, credit decrement and unlock insert either all commit or
 * none do. If two unlock requests race, Convex's optimistic concurrency
 * control retries the loser, which then sees the committed state (the existing
 * unlock row, or the decremented balance) and cannot overspend.
 */

// Above the largest allowance (30, more with rollover), so it only slows automated scraping.
const UNLOCK_RATE = { max: 60, windowMs: 60 * 60 * 1000 };

async function getContactRow(ctx: QueryCtx, profileId: Id<"profiles">) {
  return await ctx.db
    .query("privateContacts")
    .withIndex("by_profile", (q) => q.eq("profileId", profileId))
    .unique();
}

function contactIsShareable(c: Doc<"privateContacts"> | null): c is Doc<"privateContacts"> {
  return !!c && c.consentStatus === "granted" && !!c.consentSource && !!c.consentDate && (!!c.phone || !!c.whatsapp || !!c.alternativeContact);
}

function contactView(c: Doc<"privateContacts">) {
  return {
    phone: c.phone ?? null,
    whatsapp: c.whatsapp ?? null,
    alternativeContact: c.alternativeContact ?? null,
  };
}

async function findUnlock(ctx: QueryCtx, userId: Id<"users">, profileId: Id<"profiles">) {
  return await ctx.db
    .query("contactUnlocks")
    .withIndex("by_user_profile", (q) => q.eq("userId", userId).eq("profileId", profileId))
    .first();
}

export const unlock = mutation({
  args: { profileId: v.id("profiles") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const profile = await ctx.db.get(args.profileId);
    if (!isPubliclyVisible(profile)) {
      throw new ConvexError({ code: "NOT_AVAILABLE", message: "This profile is not available." });
    }
    // An active (unexpired, non-cancelled) membership is required, including to reopen a past unlock.
    const access = await getMemberAccess(ctx, user);
    const sub = access.subscription;
    if (!sub) {
      throw new ConvexError({ code: "NO_SUBSCRIPTION", message: "An active membership is required to unlock contacts." });
    }
    const category = categoryOf(profile);
    if (!canAccessCategory(access.tier, category)) {
      throw new ConvexError({
        code: "TIER_REQUIRED",
        requiredTier: category,
        message: `This is a ${TIER_LABEL[category]} profile. Upgrade your membership to unlock it.`,
      });
    }
    const contact = await getContactRow(ctx, profile._id);
    const credits = await getCreditsForSubscription(ctx, sub._id);

    // Same profile only once per user; reopening never costs a credit.
    const existing = await findUnlock(ctx, user._id, profile._id);
    if (existing) {
      if (!contactIsShareable(contact)) {
        throw new ConvexError({ code: "CONTACT_UNAVAILABLE", message: "Contact details for this profile are no longer shared." });
      }
      return { alreadyUnlocked: true, contact: contactView(contact), remainingCredits: credits?.remainingCredits ?? 0 };
    }

    if (!contactIsShareable(contact)) {
      throw new ConvexError({ code: "CONTACT_UNAVAILABLE", message: "Contact details are not available for this profile." });
    }
    if (!credits || credits.remainingCredits <= 0) {
      throw new ConvexError({ code: "NO_CREDITS", message: "You have used all contact unlocks for this membership." });
    }
    // Slows automated scraping; credits are the real cap.
    await enforceRateLimit(ctx, `unlock:${user._id}`, UNLOCK_RATE);

    const now = Date.now();
    // Deduct exactly one credit, atomically with the unlock record.
    await ctx.db.patch(credits._id, {
      usedCredits: credits.usedCredits + 1,
      remainingCredits: credits.remainingCredits - 1,
      updatedAt: now,
    });
    await ctx.db.insert("contactUnlocks", {
      userId: user._id,
      profileId: profile._id,
      subscriptionId: sub._id,
      creditsUsed: 1,
      unlockedAt: now,
      membershipTierAtUnlock: access.tier!,
      categoryAtUnlock: category,
    });
    await logAudit(ctx, {
      adminId: user._id,
      action: "contact.unlocked",
      targetType: "profile",
      targetId: profile._id,
      metadata: { subscriptionId: sub._id, tier: access.tier, category },
    });
    return { alreadyUnlocked: false, contact: contactView(contact), remainingCredits: credits.remainingCredits - 1 };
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
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const member: Access = await getMemberAccess(ctx, user);
    const rows = await ctx.db.query("contactUnlocks").withIndex("by_user", (q) => q.eq("userId", user._id)).order("desc").take(500);
    return await Promise.all(
      rows.map(async (u) => {
        const p = await ctx.db.get(u.profileId);
        const visible = isPubliclyVisible(p);
        const category = visible ? categoryOf(p) : (u.categoryAtUnlock ?? null);
        const covered = visible && canAccessPremium(member, p);
        const c = covered ? await getContactRow(ctx, u.profileId) : null;
        const main = visible ? ((await publicPhotoUrls(ctx, p, 1))[0] ?? null) : null;
        return {
          _id: u._id,
          profileId: u.profileId,
          unlockedAt: u.unlockedAt,
          membershipTierAtUnlock: u.membershipTierAtUnlock ?? null,
          category,
          available: visible,
          // Why details are hidden: no active membership, or it doesn't cover the category.
          locked: !visible ? ("unavailable" as const) : covered ? null : member.subscription ? ("tier" as const) : ("expired" as const),
          contact: covered && contactIsShareable(c) ? contactView(c) : null,
          displayName: visible ? p.displayName : "Profile no longer available",
          city: visible ? p.city : null,
          photoUrl: main,
        };
      }),
    );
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
          customerEmail: user?.email ?? "(closed account)",
          profileId: u.profileId,
          profileName: p?.displayName ?? "(deleted profile)",
          planName: sub?.planName ?? "—",
          membershipTierAtUnlock: u.membershipTierAtUnlock ?? sub?.tier ?? null,
          categoryAtUnlock: u.categoryAtUnlock ?? null,
          creditsUsed: u.creditsUsed,
        };
      }),
    );
  },
});
