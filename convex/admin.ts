import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { hasPermission, requirePermission, roleOf } from "./lib/permissions";
import { creditLevel, getActiveSubscription, getCreditsForSubscription } from "./lib/subscriptions";
import { role, userStatus } from "./lib/validators";
import { accountLabel } from "./lib/username";

const DAY = 24 * 60 * 60 * 1000;

function dayKey(ts: number) {
  return new Date(ts).toISOString().slice(0, 10);
}

/**
 * Dashboard metrics computed from real records. (Full-table scans are fine at
 * launch scale; move to @convex-dev/aggregate counters as data grows.)
 */
export const dashboard = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requirePermission(ctx, "dashboard.read");
    const canMoney = hasPermission(viewer, "payments.read");
    const canCustomers = hasPermission(viewer, "customers.read");
    const now = Date.now();

    const users = await ctx.db.query("users").collect();
    const customers = users.filter((u) => roleOf(u) === "customer" && (u.status ?? "active") !== "closed");

    const activeSubs = (await ctx.db.query("subscriptions").withIndex("by_status_end", (q) => q.eq("status", "active").gt("currentPeriodEnd", now)).collect());
    const byPlan: Record<string, { planName: string; count: number }> = {};
    for (const s of activeSubs) {
      byPlan[s.planCode] ??= { planName: s.planName, count: 0 };
      byPlan[s.planCode].count++;
    }

    const published = await ctx.db.query("profiles").withIndex("by_publication", (q) => q.eq("publicationStatus", "published")).collect();
    const allProfiles = await ctx.db.query("profiles").collect();

    const successful = await ctx.db.query("payments").withIndex("by_status", (q) => q.eq("status", "success")).collect();
    const revenueByCurrency: Record<string, number> = {};
    for (const p of successful) revenueByCurrency[p.currency] = (revenueByCurrency[p.currency] ?? 0) + p.amount;

    const unlockCount = (await ctx.db.query("contactUnlocks").collect()).length;
    const openReports = (await ctx.db.query("reports").withIndex("by_status", (q) => q.eq("status", "open")).collect()).length;
    const openRequests = (await ctx.db.query("removalRequests").withIndex("by_status", (q) => q.eq("status", "open")).collect()).length;

    // 30-day series
    const start = now - 29 * DAY;
    const days: string[] = [];
    for (let i = 0; i < 30; i++) days.push(dayKey(start + i * DAY));
    const revenueSeries = Object.fromEntries(days.map((d) => [d, 0]));
    const subsSeries = Object.fromEntries(days.map((d) => [d, 0]));
    for (const p of successful) {
      const k = dayKey(p.verifiedAt ?? p.createdAt);
      if (k in revenueSeries) revenueSeries[k] += p.amount;
    }
    const recentSubs = await ctx.db.query("subscriptions").order("desc").take(1000);
    for (const s of recentSubs) {
      const k = dayKey(s.startDate);
      if (k in subsSeries) subsSeries[k] += 1;
    }

    const recentPayments = canMoney
      ? await Promise.all(
          (await ctx.db.query("payments").withIndex("by_created").order("desc").take(6)).map(async (p) => ({
            _id: p._id,
            customerEmail: accountLabel(await ctx.db.get(p.userId)),
            planName: p.planSnapshot.name,
            amount: p.amount,
            currency: p.currency,
            status: p.status,
            createdAt: p.createdAt,
          })),
        )
      : [];
    const recentRegistrations = canCustomers
      ? customers.sort((a, b) => b._creationTime - a._creationTime).slice(0, 6).map((u) => ({ _id: u._id, email: accountLabel(u), name: u.name ?? "", createdAt: u._creationTime }))
      : [];
    const recentSubscriptions = canMoney
      ? await Promise.all(
          recentSubs.slice(0, 6).map(async (s) => ({
            _id: s._id,
            customerEmail: accountLabel(await ctx.db.get(s.userId)),
            planName: s.planName,
            status: s.status,
            startDate: s.startDate,
          })),
        )
      : [];
    const activity = await ctx.db.query("auditLogs").withIndex("by_timestamp").order("desc").take(40);
    const withNames = async (logs: Doc<"auditLogs">[]) =>
      await Promise.all(
        logs.map(async (l) => {
          const a = l.adminId ? await ctx.db.get(l.adminId) : null;
          return { _id: l._id, action: l.action, targetType: l.targetType, targetId: l.targetId ?? null, timestamp: l.timestamp, actor: a ? (a.name ?? a.email ?? "Staff") : "System" };
        }),
      );

    return {
      metrics: {
        totalCustomers: canCustomers ? customers.length : null,
        activeSubscribers: canMoney ? activeSubs.length : null,
        subscribersByPlan: canMoney ? byPlan : null,
        publishedProfiles: published.length,
        verifiedProfiles: published.filter((p) => p.verificationStatus === "verified").length,
        totalProfiles: allProfiles.length,
        successfulPayments: canMoney ? successful.length : null,
        revenueByCurrency: canMoney ? revenueByCurrency : null,
        totalUnlocks: canMoney ? unlockCount : null,
        pendingReports: openReports + openRequests,
      },
      revenueSeries: canMoney ? days.map((d) => ({ date: d, value: revenueSeries[d] })) : null,
      subscriptionSeries: canMoney ? days.map((d) => ({ date: d, value: subsSeries[d] })) : null,
      recentPayments,
      recentRegistrations,
      recentSubscriptions,
      recentProfileActivity: await withNames(activity.filter((l) => l.targetType === "profile").slice(0, 6)),
      recentAdminActivity: await withNames(activity.filter((l) => l.adminId).slice(0, 8)),
    };
  },
});

// ---------- Customers ----------

export const customers = query({
  args: { search: v.optional(v.string()), status: v.optional(userStatus) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "customers.read");
    const s = args.search?.trim().toLowerCase();
    const all = await ctx.db.query("users").order("desc").take(2000);
    const rows = all.filter(
      (u) =>
        roleOf(u) === "customer" &&
        (!args.status || (u.status ?? "active") === args.status) &&
        (!s || (u.email ?? "").includes(s) || (u.name ?? "").toLowerCase().includes(s)),
    );
    return await Promise.all(
      rows.slice(0, 300).map(async (u) => {
        const sub = await getActiveSubscription(ctx, u._id);
        const credits = sub ? await getCreditsForSubscription(ctx, sub._id) : null;
        return {
          _id: u._id,
          name: u.name ?? "",
          email: accountLabel(u),
          status: u.status ?? "active",
          createdAt: u._creationTime,
          planName: sub?.planName ?? null,
          remainingCredits: credits?.remainingCredits ?? null,
        };
      }),
    );
  },
});

export const customerDetail = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const viewer = await requirePermission(ctx, "customers.read");
    const u = await ctx.db.get(args.userId);
    if (!u) return null;
    const subs = await ctx.db.query("subscriptions").withIndex("by_user", (q) => q.eq("userId", u._id)).order("desc").take(50);
    const payments = hasPermission(viewer, "payments.read")
      ? await ctx.db.query("payments").withIndex("by_user", (q) => q.eq("userId", u._id)).order("desc").take(50)
      : [];
    const unlocks = await ctx.db.query("contactUnlocks").withIndex("by_user", (q) => q.eq("userId", u._id)).order("desc").take(100);
    const reports = await ctx.db.query("reports").withIndex("by_reporter", (q) => q.eq("reporterId", u._id)).order("desc").take(50);
    const active = await getActiveSubscription(ctx, u._id);
    const credits = active ? await getCreditsForSubscription(ctx, active._id) : null;
    const tg = await ctx.db.query("telegramAccounts").withIndex("by_user", (q) => q.eq("userId", u._id)).unique();
    return {
      telegram: tg ? { username: tg.username ?? null, firstName: tg.firstName ?? null, linkedAt: tg.linkedAt, lastSeenAt: tg.lastSeenAt ?? null, botBlocked: !!tg.botBlocked } : null,
      user: { _id: u._id, name: u.name ?? "", email: u.email ?? "", username: u.username ?? "", phone: u.phone ?? "", status: u.status ?? "active", role: roleOf(u), createdAt: u._creationTime, suspendedReason: u.suspendedReason ?? "" },
      activeSubscription: active ? { _id: active._id, planName: active.planName, currentPeriodEnd: active.currentPeriodEnd, creditId: credits?._id ?? null, remainingCredits: credits?.remainingCredits ?? 0, totalCredits: credits?.totalCredits ?? 0 } : null,
      subscriptions: subs.map((s) => ({ _id: s._id, planName: s.planName, status: s.status, startDate: s.startDate, currentPeriodEnd: s.currentPeriodEnd })),
      payments: payments.map((p) => ({ _id: p._id, reference: p.reference, amount: p.amount, currency: p.currency, status: p.status, createdAt: p.createdAt })),
      unlocks: await Promise.all(unlocks.map(async (x) => ({ _id: x._id, profileId: x.profileId, profileName: (await ctx.db.get(x.profileId))?.displayName ?? "(deleted)", unlockedAt: x.unlockedAt, source: x.source ?? "web" }))),
      reports: reports.map((r) => ({ _id: r._id, reason: r.reason, status: r.status, createdAt: r.createdAt })),
    };
  },
});

export const setCustomerStatus = mutation({
  args: { userId: v.id("users"), status: v.union(v.literal("active"), v.literal("suspended")), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "customers.manage");
    const u = await ctx.db.get(args.userId);
    if (!u) throw new ConvexError("User not found.");
    if (roleOf(u) !== "customer") throw new ConvexError("Use staff management to change staff accounts.");
    if ((u.status ?? "active") === "closed") throw new ConvexError("This account is closed.");
    const reason = args.reason?.trim().slice(0, 300);
    if (args.status === "suspended" && !reason) throw new ConvexError("Please give a reason for the suspension.");
    await ctx.db.patch(u._id, { status: args.status, suspendedReason: args.status === "suspended" ? reason : undefined });
    await logAudit(ctx, { adminId: admin._id, action: args.status === "suspended" ? "customer.suspended" : "customer.reactivated", targetType: "user", targetId: u._id, metadata: { reason: reason ?? null } });
  },
});

// ---------- Credits ----------

// Newest records read per list on the credits screen.
const CREDIT_MEMBERS_MAX = 1000;
const CREDIT_HISTORY_MAX = 300;

/**
 * Contact credits for staff. `members` has every current membership (fewest
 * credits left first); `ended` has recent periods that can no longer be spent.
 * `truncated` says when there were more members than listed.
 */
export const credits = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "subscriptions.read");
    const now = Date.now();
    const live = await ctx.db
      .query("subscriptions")
      .withIndex("by_status_end", (q) => q.eq("status", "active").gt("currentPeriodEnd", now))
      .take(CREDIT_MEMBERS_MAX + 1);
    const row = async (s: Doc<"subscriptions">, c: Doc<"contactCredits"> | null) => {
      const u = await ctx.db.get(s.userId);
      const total = c?.totalCredits ?? 0;
      const remaining = c?.remainingCredits ?? 0;
      return {
        _id: s._id,
        creditId: c?._id ?? null,
        userId: s.userId,
        customerName: u?.name ?? "",
        customerEmail: accountLabel(u),
        customerUsername: u?.username ?? null,
        planName: s.planName,
        subscriptionStatus: s.status === "active" && s.currentPeriodEnd <= now ? ("expired" as const) : s.status,
        totalCredits: total,
        usedCredits: c?.usedCredits ?? 0,
        remainingCredits: remaining,
        level: creditLevel(remaining, total),
        periodStart: s.currentPeriodStart,
        periodEnd: s.currentPeriodEnd,
      };
    };
    const members = await Promise.all(
      live.slice(0, CREDIT_MEMBERS_MAX).map(async (s) => await row(s, await getCreditsForSubscription(ctx, s._id))),
    );
    members.sort((a, b) => a.remainingCredits - b.remainingCredits || a.periodEnd - b.periodEnd);
    const recent = await ctx.db.query("contactCredits").order("desc").take(CREDIT_HISTORY_MAX);
    const ended = await Promise.all(
      recent.map(async (c) => {
        const s = await ctx.db.get(c.subscriptionId);
        return s && !(s.status === "active" && s.currentPeriodEnd > now) ? await row(s, c) : null;
      }),
    );
    const adjustments = await ctx.db.query("creditAdjustments").order("desc").take(50);
    return {
      members,
      truncated: live.length > CREDIT_MEMBERS_MAX,
      ended: ended.filter((r) => r !== null),
      adjustments: await Promise.all(
        adjustments.map(async (a) => ({
          _id: a._id,
          customerEmail: accountLabel(await ctx.db.get(a.userId)),
          adminName: (await ctx.db.get(a.adminId))?.email ?? "Staff",
          delta: a.delta,
          reason: a.reason,
          createdAt: a.createdAt,
        })),
      ),
    };
  },
});

/** Support adjustment of an existing credit balance (e.g. a contact that did not work). */
export const adjustCredits = mutation({
  args: { creditId: v.id("contactCredits"), delta: v.number(), reason: v.string() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "credits.adjust");
    const c = await ctx.db.get(args.creditId);
    if (!c) throw new ConvexError("Credit record not found.");
    if (!Number.isInteger(args.delta) || args.delta === 0 || Math.abs(args.delta) > 50) throw new ConvexError("Adjustment must be a non-zero whole number up to ±50.");
    const reason = args.reason.trim();
    if (reason.length < 5) throw new ConvexError("Please give a reason (at least 5 characters).");
    const sub = await ctx.db.get(c.subscriptionId);
    if (!sub || sub.status !== "active" || sub.currentPeriodEnd <= Date.now()) throw new ConvexError("Credits can only be adjusted on an active subscription.");
    const remaining = c.remainingCredits + args.delta;
    if (remaining < 0) throw new ConvexError("Adjustment would make the balance negative.");
    const now = Date.now();
    await ctx.db.patch(c._id, { totalCredits: c.totalCredits + args.delta, remainingCredits: remaining, updatedAt: now });
    await ctx.db.insert("creditAdjustments", { creditId: c._id, userId: c.userId, adminId: admin._id, delta: args.delta, reason: reason.slice(0, 300), createdAt: now });
    await logAudit(ctx, { adminId: admin._id, action: "credits.adjusted", targetType: "user", targetId: c.userId, metadata: { delta: args.delta, reason } });
  },
});

// ---------- Staff ----------

export const staff = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "admins.manage");
    const out: { _id: Id<"users">; email: string; name: string; role: string; status: string }[] = [];
    for (const r of ["super_admin", "admin", "moderator"] as const) {
      const rows = await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", r)).collect();
      out.push(...rows.map((u) => ({ _id: u._id, email: u.email ?? "", name: u.name ?? "", role: r, status: u.status ?? "active" })));
    }
    return out;
  },
});

export const setRoleByEmail = mutation({
  args: { email: v.string(), role },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "admins.manage");
    const u = await ctx.db.query("users").withIndex("email", (q) => q.eq("email", args.email.trim().toLowerCase())).unique();
    if (!u) throw new ConvexError("No account with that email. Ask them to register first.");
    if ((u.status ?? "active") !== "active") throw new ConvexError("That account is not active.");
    if (u._id === admin._id) throw new ConvexError("You cannot change your own role.");
    const from = roleOf(u);
    if (from === "super_admin" && args.role !== "super_admin") {
      const supers = await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", "super_admin")).collect();
      if (supers.length <= 1) throw new ConvexError("At least one super admin is required.");
    }
    await ctx.db.patch(u._id, { role: args.role });
    await logAudit(ctx, { adminId: admin._id, action: "admin.role_changed", targetType: "user", targetId: u._id, metadata: { from, to: args.role } });
  },
});

// ---------- Audit ----------

export const auditLogs = query({
  args: { targetType: v.optional(v.string()), action: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "audit.read");
    let rows = await ctx.db.query("auditLogs").withIndex("by_timestamp").order("desc").take(500);
    if (args.targetType) rows = rows.filter((r) => r.targetType === args.targetType);
    const a = args.action?.trim().toLowerCase();
    if (a) rows = rows.filter((r) => r.action.toLowerCase().includes(a));
    const names = new Map<string, string>();
    return await Promise.all(
      rows.slice(0, 300).map(async (r) => {
        let actor = "System";
        if (r.adminId) {
          if (!names.has(r.adminId)) {
            const u = await ctx.db.get(r.adminId);
            names.set(r.adminId, u?.email ?? u?.name ?? "Unknown");
          }
          actor = names.get(r.adminId)!;
        }
        return { _id: r._id, action: r.action, targetType: r.targetType, targetId: r.targetId ?? null, timestamp: r.timestamp, actor, metadata: r.metadata ?? null };
      }),
    );
  },
});
