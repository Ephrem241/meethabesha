import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { canViewProfile, getAccess, hasMembership } from "./lib/access";
import { getViewer, requirePermission, requireUser } from "./lib/permissions";
import { isPubliclyVisible, publicPhotoUrls } from "./lib/profiles";
import { getActiveSubscription, getCreditsForSubscription } from "./lib/subscriptions";

/**
 * Contact unlocking.
 *
 * `unlock` runs as a single serializable Convex transaction: the duplicate
 * check, credit check, credit decrement and unlock insert either all commit or
 * none do. If two unlock requests race, Convex's optimistic concurrency
 * control retries the loser, which then sees the existing unlock row and
 * returns it without deducting another credit.
 */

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
    // Members can only unlock profiles their plan includes (or the free samples). Customers
    // without a plan fall through to the NO_SUBSCRIPTION error below, which tells them what to do.
    const access = await getAccess(ctx, user);
    if (hasMembership(access) && !(await canViewProfile(ctx, user, access, profile))) {
      throw new ConvexError({ code: "NOT_AVAILABLE", message: "This profile isn't included in your plan." });
    }
    const contact = await getContactRow(ctx, profile._id);

    // Rule 2/3: same profile only once; reopening never costs a credit.
    const existing = await findUnlock(ctx, user._id, profile._id);
    if (existing) {
      if (!contactIsShareable(contact)) {
        throw new ConvexError({ code: "CONTACT_UNAVAILABLE", message: "Contact details for this profile are no longer shared." });
      }
      const sub = await getActiveSubscription(ctx, user._id);
      const credits = sub ? await getCreditsForSubscription(ctx, sub._id) : null;
      return { alreadyUnlocked: true, contact: contactView(contact), remainingCredits: credits?.remainingCredits ?? 0 };
    }

    // Rule 7: valid contact-sharing consent.
    if (!contactIsShareable(contact)) {
      throw new ConvexError({ code: "CONTACT_UNAVAILABLE", message: "Contact details are not available for this profile." });
    }
    // Rule 4/12: active, unexpired, non-cancelled subscription.
    const sub = await getActiveSubscription(ctx, user._id);
    if (!sub) {
      throw new ConvexError({ code: "NO_SUBSCRIPTION", message: "An active subscription is required to unlock contacts." });
    }
    // Rule 5: available credits.
    const credits = await getCreditsForSubscription(ctx, sub._id);
    if (!credits || credits.remainingCredits <= 0) {
      throw new ConvexError({ code: "NO_CREDITS", message: "You have used all contact credits for this period." });
    }
    const now = Date.now();
    // Rule 1/8: deduct exactly one credit, atomically with the unlock record.
    await ctx.db.patch(credits._id, {
      usedCredits: credits.usedCredits + 1,
      remainingCredits: credits.remainingCredits - 1,
      updatedAt: now,
    });
    // Rule 10: record every successful unlock.
    await ctx.db.insert("contactUnlocks", {
      userId: user._id,
      profileId: profile._id,
      subscriptionId: sub._id,
      creditsUsed: 1,
      unlockedAt: now,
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
    if (!(await canViewProfile(ctx, viewer, await getAccess(ctx, viewer), profile))) return null;
    const contact = await getContactRow(ctx, profileId);
    const shareable = contactIsShareable(contact);
    if (!viewer) {
      return { signedIn: false as const, contactAvailable: shareable };
    }
    const unlockRow = await findUnlock(ctx, viewer._id, profileId);
    const sub = await getActiveSubscription(ctx, viewer._id);
    const credits = sub ? await getCreditsForSubscription(ctx, sub._id) : null;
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
      unlocked: !!unlockRow,
      unlockedAt: unlockRow?.unlockedAt ?? null,
      // Contact details only for an existing unlock with consent still valid.
      contact: unlockRow && shareable ? contactView(contact) : null,
      isFavorite: !!favorite,
      isBlocked: !!blocked,
      subscription: sub
        ? {
            planName: sub.planName,
            currentPeriodEnd: sub.currentPeriodEnd,
            remainingCredits: credits?.remainingCredits ?? 0,
            totalCredits: credits?.totalCredits ?? 0,
          }
        : null,
    };
  },
});

export const myUnlocks = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db.query("contactUnlocks").withIndex("by_user", (q) => q.eq("userId", user._id)).order("desc").take(500);
    return await Promise.all(
      rows.map(async (u) => {
        const p = await ctx.db.get(u.profileId);
        const visible = isPubliclyVisible(p);
        const main = visible ? ((await publicPhotoUrls(ctx, p, 1))[0] ?? null) : null;
        return {
          _id: u._id,
          profileId: u.profileId,
          unlockedAt: u.unlockedAt,
          available: visible,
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
          creditsUsed: u.creditsUsed,
        };
      }),
    );
  },
});
