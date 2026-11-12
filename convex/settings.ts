import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { activeAccounts } from "./paymentAccounts";
import { requirePermission } from "./lib/permissions";
import { getSettings, SETTINGS_DEFAULTS } from "./lib/settings";

/** Public, non-sensitive settings. */
export const publicSettings = query({
  args: {},
  handler: async (ctx) => {
    const s = await getSettings(ctx);
    return {
      creditsRollover: s.creditsRollover,
      supportEmail: s.supportEmail,
      // Payments open once at least one active payment account is configured.
      paymentsOpen: (await activeAccounts(ctx)).length > 0,
    };
  },
});

export const get = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "settings.manage");
    return {
      settings: await getSettings(ctx),
      integrations: {
        activePaymentAccounts: (await activeAccounts(ctx)).length,
        emailConfigured: !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM,
        siteUrl: process.env.SITE_URL ?? null,
      },
    };
  },
});

export const update = mutation({
  args: {
    creditsRollover: v.boolean(),
    supportEmail: v.string(),
    pendingPaymentTtlHours: v.number(),
    // Optional so older clients keep working; omitted means unchanged.
    meetingResponseTtlHours: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "settings.manage");
    const supportEmail = args.supportEmail.trim();
    if (supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) throw new ConvexError("Support email is not valid.");
    if (!Number.isInteger(args.pendingPaymentTtlHours) || args.pendingPaymentTtlHours < 1 || args.pendingPaymentTtlHours > 168)
      throw new ConvexError("Pending payment expiry must be between 1 and 168 hours.");
    const meetingResponseTtlHours = args.meetingResponseTtlHours ?? (await getSettings(ctx)).meetingResponseTtlHours;
    if (!Number.isInteger(meetingResponseTtlHours) || meetingResponseTtlHours < 6 || meetingResponseTtlHours > 168)
      throw new ConvexError("Meeting response time must be between 6 and 168 hours.");
    const values = { ...args, supportEmail, meetingResponseTtlHours };
    const now = Date.now();
    for (const key of Object.keys(SETTINGS_DEFAULTS) as (keyof typeof SETTINGS_DEFAULTS)[]) {
      const row = await ctx.db.query("settings").withIndex("by_key", (q) => q.eq("key", key)).unique();
      if (row) await ctx.db.patch(row._id, { value: values[key], updatedAt: now, updatedBy: admin._id });
      else await ctx.db.insert("settings", { key, value: values[key], updatedAt: now, updatedBy: admin._id });
    }
    await logAudit(ctx, { adminId: admin._id, action: "settings.updated", targetType: "settings", metadata: values });
  },
});
