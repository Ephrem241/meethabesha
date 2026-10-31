import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { logAudit } from "./lib/audit";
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
      paymentMode: paymentMode(),
    };
  },
});

export function paymentMode(): "chapa" | "test" | "disabled" {
  const provider = process.env.PAYMENT_PROVIDER;
  if (provider === "chapa" && process.env.CHAPA_SECRET_KEY) return "chapa";
  if (provider === "test" && process.env.ALLOW_TEST_PAYMENTS === "true") return "test";
  return "disabled";
}

export const get = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "settings.manage");
    return {
      settings: await getSettings(ctx),
      integrations: {
        paymentMode: paymentMode(),
        chapaConfigured: !!process.env.CHAPA_SECRET_KEY,
        chapaWebhookSecretConfigured: !!process.env.CHAPA_WEBHOOK_SECRET,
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
  },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "settings.manage");
    const supportEmail = args.supportEmail.trim();
    if (supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) throw new ConvexError("Support email is not valid.");
    if (!Number.isInteger(args.pendingPaymentTtlHours) || args.pendingPaymentTtlHours < 1 || args.pendingPaymentTtlHours > 168)
      throw new ConvexError("Pending payment expiry must be between 1 and 168 hours.");
    const values = { ...args, supportEmail };
    const now = Date.now();
    for (const key of Object.keys(SETTINGS_DEFAULTS) as (keyof typeof SETTINGS_DEFAULTS)[]) {
      const row = await ctx.db.query("settings").withIndex("by_key", (q) => q.eq("key", key)).unique();
      if (row) await ctx.db.patch(row._id, { value: values[key], updatedAt: now, updatedBy: admin._id });
      else await ctx.db.insert("settings", { key, value: values[key], updatedAt: now, updatedBy: admin._id });
    }
    await logAudit(ctx, { adminId: admin._id, action: "settings.updated", targetType: "settings", metadata: values });
  },
});
