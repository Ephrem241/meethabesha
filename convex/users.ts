import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { subscriptionTier } from "./lib/access";
import { purgeMemberInquiries } from "./lib/inquiries";
import { closeSubscriberMeetings } from "./lib/meetings/lifecycle";
import { purgePushSubscriptions } from "./lib/push";
import { authUserId, getViewer, permissionsFor, requireUser, roleOf } from "./lib/permissions";
import { getActiveSubscription, getCreditsForSubscription } from "./lib/subscriptions";
import { accessibleCategories } from "./lib/tiers";
import { removeLink } from "./lib/telegram/accounts";
import { assertUsernameAvailable, normalizeUsername, USERNAME_RE, usernameLoginId, validateUsername } from "./lib/username";
import { role } from "./lib/validators";

/** The signed-in user with their role, permissions and a subscription summary. */
export const viewer = query({
  args: {},
  handler: async (ctx) => {
    const userId = await authUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    if (!user) return null;
    const status = user.status ?? "active";
    const r = roleOf(user);
    const sub = status === "active" ? await getActiveSubscription(ctx, user._id) : null;
    const credits = sub ? await getCreditsForSubscription(ctx, sub._id) : null;
    const tier = sub ? await subscriptionTier(ctx, sub) : null;
    return {
      _id: user._id,
      name: user.name ?? null,
      email: user.email ?? null,
      username: user.username ?? null,
      phone: user.phone ?? null,
      status,
      role: r,
      isStaff: r !== "customer",
      permissions: permissionsFor(r),
      adultConfirmed: !!user.adultConfirmedAt,
      createdAt: user._creationTime,
      subscription: sub
        ? {
            planName: sub.planName,
            planCode: sub.planCode,
            currentPeriodEnd: sub.currentPeriodEnd,
            remainingCredits: credits?.remainingCredits ?? 0,
            totalCredits: credits?.totalCredits ?? 0,
            usedCredits: credits?.usedCredits ?? 0,
            advancedFilters: sub.advancedFilters,
            // Membership tier and the profile categories it opens (cumulative).
            tier,
            accessibleCategories: accessibleCategories(tier),
          }
        : null,
    };
  },
});

export const updateMyAccount = mutation({
  args: { name: v.string(), phone: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const name = args.name.trim();
    if (name.length < 1 || name.length > 80) throw new ConvexError("Name must be 1–80 characters.");
    const phone = args.phone?.trim() || undefined;
    if (phone && !/^\+?[0-9 ()-]{7,20}$/.test(phone)) throw new ConvexError("Please enter a valid phone number.");
    await ctx.db.patch(user._id, { name, phone });
  },
});

/** Sets, changes or (with null / "") removes the signed-in user's private sign-in username. */
export const setMyUsername = mutation({
  args: { username: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (args.username === null || args.username.trim() === "") {
      if (!user.email) throw new ConvexError("Your account has no email, so you sign in with your username. It can be changed but not removed.");
      await ctx.db.patch(user._id, { username: undefined });
      return null;
    }
    const username = validateUsername(args.username);
    await assertUsernameAvailable(ctx, username, user._id);
    // Accounts without an email log in with their username: move the password login to the new name.
    if (!user.email && user.username && user.username !== username) {
      const login = await ctx.db
        .query("authAccounts")
        .withIndex("providerAndAccountId", (q) => q.eq("provider", "password").eq("providerAccountId", usernameLoginId(user.username!)))
        .unique();
      if (login) await ctx.db.patch(login._id, { providerAccountId: usernameLoginId(username) });
    }
    await ctx.db.patch(user._id, { username });
    return username;
  },
});

/**
 * Sign-in support: the password-login ID of the active account with this
 * username (its email, or its username login ID when it has no email), or null.
 */
export const emailForUsername = internalQuery({
  args: { username: v.string() },
  handler: async (ctx, args) => {
    const username = normalizeUsername(args.username);
    if (!USERNAME_RE.test(username)) return null;
    const user = await ctx.db
      .query("users")
      .withIndex("by_username", (q) => q.eq("username", username))
      .first();
    if (!user || (user.status ?? "active") === "closed") return null;
    return user.email ?? usernameLoginId(username);
  },
});

/**
 * Account closure: removes login credentials and personal identifiers, and
 * cancels any active subscription. Payment records are retained (with no
 * contact details) for accounting.
 */
export const closeMyAccount = mutation({
  args: { confirm: v.literal("CLOSE") },
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (roleOf(user) === "super_admin") {
      throw new ConvexError("A super admin account cannot be closed. Transfer the role first.");
    }
    const now = Date.now();
    const subs = await ctx.db
      .query("subscriptions")
      .withIndex("by_user_status", (q) => q.eq("userId", user._id).eq("status", "active"))
      .collect();
    for (const s of subs) {
      await ctx.db.patch(s._id, { status: "cancelled", cancelledAt: now, cancelReason: "account_closed", updatedAt: now });
    }
    for (const table of ["favorites", "blocks"] as const) {
      const rows = await ctx.db.query(table).withIndex("by_user", (q) => q.eq("userId", user._id)).collect();
      for (const r of rows) await ctx.db.delete(r._id);
    }
    // Telegram link, Telegram sessions, pairing codes and saved preferences.
    await removeLink(ctx, user._id, { adminId: user._id, reason: "account_closed" });
    for (const p of await ctx.db.query("discoveryPreferences").withIndex("by_user", (q) => q.eq("userId", user._id)).collect()) await ctx.db.delete(p._id);
    // Push subscriptions on every device.
    await purgePushSubscriptions(ctx, user._id);
    // Profile inquiry conversations, messages and attachment files.
    const purged = await purgeMemberInquiries(ctx, user._id);
    if (purged.conversations) {
      await logAudit(ctx, { adminId: user._id, action: "inquiry.account_purged", targetType: "user", targetId: user._id, metadata: purged });
    }
    // Meeting requests: cancel those in progress (owners are told) and clear their free text.
    const meetings = await closeSubscriberMeetings(ctx, user._id);
    if (meetings.requests) {
      await logAudit(ctx, { adminId: user._id, action: "meeting.account_closed", targetType: "user", targetId: user._id, metadata: meetings });
    }
    const accounts = await ctx.db
      .query("authAccounts")
      .withIndex("userIdAndProvider", (q) => q.eq("userId", user._id))
      .collect();
    for (const a of accounts) await ctx.db.delete(a._id);
    const sessions = await ctx.db
      .query("authSessions")
      .withIndex("userId", (q) => q.eq("userId", user._id))
      .collect();
    for (const s of sessions) {
      const tokens = await ctx.db
        .query("authRefreshTokens")
        .withIndex("sessionId", (q) => q.eq("sessionId", s._id))
        .collect();
      for (const t of tokens) await ctx.db.delete(t._id);
      await ctx.db.delete(s._id);
    }
    await ctx.db.patch(user._id, {
      name: undefined,
      email: undefined,
      username: undefined,
      phone: undefined,
      status: "closed",
      closedAt: now,
    });
    await logAudit(ctx, { adminId: user._id, action: "account.closed", targetType: "user", targetId: user._id });
  },
});

/**
 * Records the 21+ confirmation for accounts created before it was collected
 * at sign-up. Required before using the Telegram bot or Mini App.
 */
export const confirmAdult = mutation({
  args: { confirm: v.literal(true) },
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (user.adultConfirmedAt) return;
    await ctx.db.patch(user._id, { adultConfirmedAt: Date.now() });
    await logAudit(ctx, { adminId: user._id, action: "account.adult_confirmed", targetType: "user", targetId: user._id });
  },
});

/** Lightweight check used by layouts. */
export const isSignedIn = query({
  args: {},
  handler: async (ctx) => !!(await getViewer(ctx)),
});

/**
 * Bootstrap / emergency role assignment. Internal: only callable with a deploy
 * key, e.g. `npx convex run users:grantRole '{"email":"you@example.com","role":"super_admin"}'`.
 */
export const grantRole = internalMutation({
  args: { email: v.string(), role },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", args.email.trim().toLowerCase()))
      .unique();
    if (!user) throw new ConvexError("No user with that email. Register first, then grant the role.");
    await ctx.db.patch(user._id, { role: args.role });
    await logAudit(ctx, {
      action: "admin.role_granted",
      targetType: "user",
      targetId: user._id,
      metadata: { role: args.role, via: "cli" },
    });
    return user._id;
  },
});
