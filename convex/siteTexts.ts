import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { requirePermission } from "./lib/permissions";
import { checkText, isSiteTextKey, sameText, siteTextField, TEXT_ROW_END, TEXT_ROW_PREFIX, type SiteTextKey, type TextValue } from "./lib/siteTexts";

/**
 * Admin control of the website texts. The list of texts and their original
 * wording is in lib/siteTexts.ts; only changed texts are stored here.
 */

async function savedRows(ctx: QueryCtx) {
  const rows = await ctx.db
    .query("settings")
    .withIndex("by_key", (q) => q.gte("key", TEXT_ROW_PREFIX).lt("key", TEXT_ROW_END))
    .collect();
  return rows.flatMap((row) => {
    const key = row.key.slice(TEXT_ROW_PREFIX.length);
    // Texts that no longer exist on the site are ignored.
    return isSiteTextKey(key) ? [{ key, value: row.value as TextValue, updatedAt: row.updatedAt, updatedBy: row.updatedBy }] : [];
  });
}

const findRow = (ctx: QueryCtx, key: SiteTextKey) =>
  ctx.db.query("settings").withIndex("by_key", (q) => q.eq("key", TEXT_ROW_PREFIX + key)).unique();

function requireKey(key: string): SiteTextKey {
  if (!isSiteTextKey(key)) throw new ConvexError("This text doesn't exist.");
  return key;
}

/** The changed texts, for rendering the public pages. */
export const published = query({
  args: {},
  handler: async (ctx) => (await savedRows(ctx)).map(({ key, value }) => ({ key, value })),
});

/** The changed texts with who changed them and when. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "content.manage");
    return await Promise.all(
      (await savedRows(ctx)).map(async ({ updatedBy, ...row }) => {
        const user = updatedBy ? await ctx.db.get(updatedBy) : null;
        return { ...row, updatedBy: user?.name ?? user?.email ?? null };
      }),
    );
  },
});

/** Replaces one text (for lists: all entries, in order). */
export const save = mutation({
  args: {
    key: v.string(),
    value: v.union(v.string(), v.array(v.object({ title: v.string(), body: v.string() }))),
  },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "content.manage");
    const key = requireKey(args.key);
    const field = siteTextField(key);
    const checked = checkText(field, args.value);
    if ("problem" in checked) throw new ConvexError(checked.problem);
    const { value } = checked;
    const row = await findRow(ctx, key);
    if (sameText(value, field.value)) {
      // Back to the original wording: nothing to store.
      if (row) await ctx.db.delete(row._id);
    } else if (row) {
      await ctx.db.patch(row._id, { value, updatedAt: Date.now(), updatedBy: admin._id });
    } else {
      await ctx.db.insert("settings", { key: TEXT_ROW_PREFIX + key, value, updatedAt: Date.now(), updatedBy: admin._id });
    }
    await logAudit(ctx, { adminId: admin._id, action: "text.updated", targetType: "text", metadata: { text: key } });
  },
});

/** Deletes the change, so the original wording shows again. */
export const reset = mutation({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "content.manage");
    const key = requireKey(args.key);
    const row = await findRow(ctx, key);
    if (!row) return;
    await ctx.db.delete(row._id);
    await logAudit(ctx, { adminId: admin._id, action: "text.reset", targetType: "text", metadata: { text: key } });
  },
});
