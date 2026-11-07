import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Telegram bot and AI assistant configuration, stored as two rows of the
 * `settings` table (keys "telegram.bot" and "ai.config"). Kept apart from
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

/** Models the assistant may use. The default comes first. */
export const AI_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"] as const;
export type AiModel = (typeof AI_MODELS)[number];
export const AI_EFFORTS = ["low", "medium", "high"] as const;
export type AiEffort = (typeof AI_EFFORTS)[number];

export const AI_DEFAULTS = {
  enabled: true,
  model: "claude-opus-5-5" as AiModel,
  effort: "low" as AiEffort,
  /** Messages per member per UTC day, across the bot and the Mini App. */
  dailyLimit: 40,
  /** Extra operator guidance appended to the system prompt for new conversations. */
  guidance: "",
};
export type AiConfig = typeof AI_DEFAULTS;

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

export async function getAiConfig(ctx: QueryCtx): Promise<AiConfig> {
  const cfg = merge(AI_DEFAULTS, (await readRow(ctx, "ai.config"))?.value);
  if (!(AI_MODELS as readonly string[]).includes(cfg.model)) cfg.model = AI_DEFAULTS.model;
  if (!(AI_EFFORTS as readonly string[]).includes(cfg.effort)) cfg.effort = AI_DEFAULTS.effort;
  return cfg;
}

/** `userId` is omitted for command-line changes (internal functions in convex/telegram/admin.ts). */
export async function writeConfigRow(ctx: MutationCtx, key: "telegram.bot" | "ai.config", value: unknown, userId?: Id<"users">) {
  const row = await readRow(ctx, key);
  const now = Date.now();
  if (row) await ctx.db.patch(row._id, { value, updatedAt: now, updatedBy: userId });
  else await ctx.db.insert("settings", { key, value, updatedAt: now, updatedBy: userId });
}

/** Whether the AI assistant can run at all (enabled by admins and an API key is set). */
export function aiKeyConfigured() {
  return !!process.env.ANTHROPIC_API_KEY;
}
