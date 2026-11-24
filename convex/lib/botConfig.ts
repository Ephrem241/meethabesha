import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Telegram bot configuration, stored as a row of the `settings` table
 * (key "telegram.bot"). Kept apart from
 * SETTINGS_DEFAULTS in lib/settings.ts, which `settings.update` rewrites as a whole.
 */

export const BOT_DEFAULTS = {
  /** Replies with a maintenance notice to everything except payments. */
  maintenance: false,
  /** Send blurred profile photos in chat. When off, cards are text only. */
  sendPhotos: true,
  /** Show "Open app" buttons and allow Mini App sign-in. */
  miniAppEnabled: true,
  /** Optional extra welcome line shown after /start. */
  welcomeEn: "",
  welcomeAm: "",
};
export type BotSettings = typeof BOT_DEFAULTS;

async function readRow(ctx: QueryCtx, key: string) {
  return await ctx.db.query("settings").withIndex("by_key", (q) => q.eq("key", key)).unique();
}

function merge<T extends Record<string, unknown>>(defaults: T, value: unknown): T {
  const out: Record<string, unknown> = { ...defaults };
  if (value && typeof value === "object") {
    for (const k of Object.keys(defaults)) {
      const v = (value as Record<string, unknown>)[k];
      if (typeof v === typeof defaults[k]) out[k] = v;
    }
  }
  return out as T;
}

export async function getBotSettings(ctx: QueryCtx): Promise<BotSettings> {
  return merge(BOT_DEFAULTS, (await readRow(ctx, "telegram.bot"))?.value);
}

/** `userId` is omitted for command-line changes (internal functions in convex/telegram/admin.ts). */
export async function writeConfigRow(ctx: MutationCtx, key: "telegram.bot", value: unknown, userId?: Id<"users">) {
  const row = await readRow(ctx, key);
  const now = Date.now();
  if (row) await ctx.db.patch(row._id, { value, updatedAt: now, updatedBy: userId });
  else await ctx.db.insert("settings", { key, value, updatedAt: now, updatedBy: userId });
}
