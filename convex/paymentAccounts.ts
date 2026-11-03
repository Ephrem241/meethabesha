import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { requirePermission } from "./lib/permissions";

/**
 * Bank / mobile-money accounts that customers transfer to before uploading
 * payment proof. Account details are meant to be shown to payers, so the
 * active list is public.
 */

function publicAccount(a: Doc<"paymentAccounts">) {
  return {
    _id: a._id,
    label: a.label,
    accountName: a.accountName,
    accountNumber: a.accountNumber,
    instructions: a.instructions ?? "",
  };
}
export type PublicPaymentAccount = ReturnType<typeof publicAccount>;

export async function activeAccounts(ctx: QueryCtx) {
  return await ctx.db
    .query("paymentAccounts")
    .withIndex("by_active_order", (q) => q.eq("isActive", true))
    .collect();
}

export const listActive = query({
  args: {},
  handler: async (ctx) => (await activeAccounts(ctx)).map(publicAccount),
});

export const listAll = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "payments.manage");
    const rows = await ctx.db.query("paymentAccounts").withIndex("by_order").collect();
    return rows.map((a) => ({ ...publicAccount(a), isActive: a.isActive, displayOrder: a.displayOrder, updatedAt: a.updatedAt }));
  },
});

const accountInput = {
  label: v.string(),
  accountName: v.string(),
  accountNumber: v.string(),
  instructions: v.optional(v.string()),
  isActive: v.boolean(),
  displayOrder: v.number(),
};

function validateAccount(a: { label: string; accountName: string; accountNumber: string; instructions?: string; displayOrder: number }) {
  const label = a.label.trim();
  const accountName = a.accountName.trim();
  const accountNumber = a.accountNumber.trim();
  if (label.length < 2 || label.length > 60) throw new ConvexError("Bank or wallet name must be 2–60 characters.");
  if (accountName.length < 2 || accountName.length > 80) throw new ConvexError("Account holder name must be 2–80 characters.");
  if (accountNumber.length < 4 || accountNumber.length > 40) throw new ConvexError("Account number must be 4–40 characters.");
  if (!Number.isInteger(a.displayOrder)) throw new ConvexError("Display order must be a whole number.");
  return { label, accountName, accountNumber, instructions: a.instructions?.trim().slice(0, 300) || undefined };
}

/** Creates an account, or updates it when `id` is given. */
export const upsert = mutation({
  args: { id: v.optional(v.id("paymentAccounts")), ...accountInput },
  handler: async (ctx, { id, ...a }) => {
    const admin = await requirePermission(ctx, "payments.manage");
    const clean = validateAccount(a);
    const fields = { ...clean, isActive: a.isActive, displayOrder: a.displayOrder, updatedAt: Date.now() };
    if (id) {
      const existing = await ctx.db.get(id);
      if (!existing) throw new ConvexError("Payment account not found.");
      await ctx.db.replace(id, fields);
      await logAudit(ctx, { adminId: admin._id, action: "payment_account.updated", targetType: "payment_account", targetId: id, metadata: { label: clean.label } });
      return id;
    }
    const newId = await ctx.db.insert("paymentAccounts", fields);
    await logAudit(ctx, { adminId: admin._id, action: "payment_account.created", targetType: "payment_account", targetId: newId, metadata: { label: clean.label } });
    return newId;
  },
});

export const setActive = mutation({
  args: { id: v.id("paymentAccounts"), isActive: v.boolean() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "payments.manage");
    const a = await ctx.db.get(args.id);
    if (!a) throw new ConvexError("Payment account not found.");
    await ctx.db.patch(args.id, { isActive: args.isActive, updatedAt: Date.now() });
    await logAudit(ctx, { adminId: admin._id, action: args.isActive ? "payment_account.enabled" : "payment_account.disabled", targetType: "payment_account", targetId: args.id, metadata: { label: a.label } });
  },
});

/** Payments keep a snapshot of the account they were paid to, so deleting is safe. */
export const remove = mutation({
  args: { id: v.id("paymentAccounts") },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "payments.manage");
    const a = await ctx.db.get(args.id);
    if (!a) throw new ConvexError("Payment account not found.");
    await ctx.db.delete(args.id);
    await logAudit(ctx, { adminId: admin._id, action: "payment_account.deleted", targetType: "payment_account", targetId: args.id, metadata: { label: a.label } });
  },
});
