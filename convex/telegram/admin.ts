import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { action, internalAction, internalMutation, internalQuery, mutation, query, type ActionCtx, type MutationCtx } from "../_generated/server";
import { logAudit } from "../lib/audit";
import { AI_EFFORTS, AI_MODELS, aiKeyConfigured, getAiConfig, getBotSettings, writeConfigRow } from "../lib/botConfig";
import { requirePermission } from "../lib/permissions";
import { removeLink } from "../lib/telegram/accounts";
import { botConfigured, botUsername, callTelegram, isPublicHttps, miniAppUrl } from "../lib/telegram/api";
import { dayKey } from "../lib/telegram/stats";

/**
 * Admin dashboard for the Telegram bot, Mini App and AI matchmaker.
 * Permissions (lib/permissions.ts):
 *  - telegram.read   analytics, linked accounts        (admin, super_admin)
 *  - telegram.manage unlink an account                 (admin, super_admin)
 *  - bot.manage      bot settings, webhook setup        (super_admin)
 *  - ai.manage       AI configuration                   (super_admin)
 *  - reports.manage  AI safety review queue             (moderator, admin, super_admin)
 */

const DAY = 24 * 60 * 60 * 1000;

const METRICS = [
  "updates",
  "commands",
  "callbacks",
  "ai_messages",
  "ai_blocked",
  "discover_views",
  "unlocks_bot",
  "unlocks_miniapp",
  "links",
  "unlinks",
  "stars_payments",
  "stars_revenue",
  "miniapp_signins",
] as const;

export const stats = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "telegram.read");
    const now = Date.now();
    const days: string[] = [];
    for (let i = 29; i >= 0; i--) days.push(dayKey(now - i * DAY));
    const rows = (await Promise.all(days.map((d) => ctx.db.query("telegramDailyStats").withIndex("by_day", (q) => q.eq("day", d)).collect()))).flat();
    const series = Object.fromEntries(METRICS.map((m) => [m, days.map((d) => ({ date: d, value: rows.find((r) => r.day === d && r.metric === m)?.count ?? 0 }))]));
    const totals = Object.fromEntries(METRICS.map((m) => [m, rows.filter((r) => r.metric === m).reduce((a, r) => a + r.count, 0)]));
    const activeSeries = await Promise.all(
      days.map(async (d) => ({ date: d, value: (await ctx.db.query("telegramDailyActive").withIndex("by_day_user", (q) => q.eq("day", d)).collect()).length })),
    );
    const accounts = await ctx.db.query("telegramAccounts").collect();
    const unlocks = await ctx.db.query("contactUnlocks").withIndex("by_unlocked", (q) => q.gt("unlockedAt", now - 30 * DAY)).collect();
    const bySource = { web: 0, telegram_bot: 0, telegram_miniapp: 0 };
    for (const u of unlocks) bySource[u.source ?? "web"]++;
    const openSafety = (await ctx.db.query("aiSafetyEvents").withIndex("by_status", (q) => q.eq("status", "open")).take(500)).length;
    return {
      days,
      series,
      totals,
      activeSeries,
      dailyActiveToday: activeSeries[activeSeries.length - 1]?.value ?? 0,
      linkedAccounts: accounts.length,
      linkedLast7Days: accounts.filter((a) => a.linkedAt > now - 7 * DAY).length,
      botBlocked: accounts.filter((a) => a.botBlocked).length,
      unlocksBySource30d: bySource,
      openSafetyEvents: openSafety,
      config: {
        botConfigured: botConfigured(),
        botUsername: botUsername(),
        webhookSecretSet: (process.env.TELEGRAM_WEBHOOK_SECRET ?? "").length >= 16,
        aiKeyConfigured: aiKeyConfigured(),
        // The assistant answers only when this is on AND the key is set.
        aiEnabled: (await getAiConfig(ctx)).enabled,
        miniAppUrl: miniAppUrl(),
        miniAppUrlValid: isPublicHttps(miniAppUrl()),
      },
    };
  },
});

export const accounts = query({
  args: { search: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "telegram.read");
    const rows = await ctx.db.query("telegramAccounts").withIndex("by_linked").order("desc").take(500);
    const s = args.search?.trim().toLowerCase();
    const out = [];
    for (const a of rows) {
      const u = await ctx.db.get(a.userId);
      const row = {
        userId: a.userId,
        email: u?.email ?? "(closed account)",
        name: u?.name ?? null,
        telegramUserId: a.telegramUserId,
        username: a.username ?? null,
        firstName: a.firstName ?? null,
        linkedVia: a.linkedVia,
        linkedAt: a.linkedAt,
        lastSeenAt: a.lastSeenAt ?? null,
        botBlocked: !!a.botBlocked,
        notifications: a.notifications,
        locale: a.locale,
      };
      if (s && ![row.email, row.name ?? "", row.username ?? "", row.firstName ?? "", row.telegramUserId].some((x) => x.toLowerCase().includes(s))) continue;
      out.push(row);
      if (out.length >= 300) break;
    }
    return out;
  },
});

export const unlinkAccount = mutation({
  args: { userId: v.id("users"), reason: v.string() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "telegram.manage");
    const reason = args.reason.trim();
    if (reason.length < 3) throw new ConvexError("Please give a reason.");
    const removed = await removeLink(ctx, args.userId, { adminId: admin._id, reason: `admin: ${reason}` });
    if (!removed) throw new ConvexError("This account has no Telegram link.");
  },
});

// ---------- Bot settings ----------

export const botSettings = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "bot.manage");
    return await getBotSettings(ctx);
  },
});

type BotInput = { maintenance: boolean; sendPhotos: boolean; miniAppEnabled: boolean; welcomeEn: string; welcomeAm: string };

async function saveBotSettings(ctx: MutationCtx, args: BotInput, adminId?: Id<"users">) {
  const value = { ...args, welcomeEn: args.welcomeEn.trim().slice(0, 500), welcomeAm: args.welcomeAm.trim().slice(0, 500) };
  await writeConfigRow(ctx, "telegram.bot", value, adminId);
  await logAudit(ctx, {
    adminId,
    action: "telegram.settings_updated",
    targetType: "settings",
    metadata: { maintenance: value.maintenance, sendPhotos: value.sendPhotos, miniAppEnabled: value.miniAppEnabled, via: adminId ? "dashboard" : "cli" },
  });
}

export const updateBotSettings = mutation({
  args: { maintenance: v.boolean(), sendPhotos: v.boolean(), miniAppEnabled: v.boolean(), welcomeEn: v.string(), welcomeAm: v.string() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "bot.manage");
    await saveBotSettings(ctx, args, admin._id);
  },
});

/**
 * Command-line only (there is no dashboard screen for this): change the bot
 * settings. Omitted fields keep their current value. Example:
 *   npx convex run --prod telegram/admin:cliSetBotSettings '{"maintenance":true}'
 */
export const cliSetBotSettings = internalMutation({
  args: { maintenance: v.optional(v.boolean()), sendPhotos: v.optional(v.boolean()), miniAppEnabled: v.optional(v.boolean()), welcomeEn: v.optional(v.string()), welcomeAm: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const current = await getBotSettings(ctx);
    const next = { ...current, ...Object.fromEntries(Object.entries(args).filter(([, x]) => x !== undefined)) } as BotInput;
    await saveBotSettings(ctx, next);
    return await getBotSettings(ctx);
  },
});

// ---------- AI configuration ----------

export const aiConfig = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "ai.manage");
    return { ...(await getAiConfig(ctx)), models: [...AI_MODELS], efforts: [...AI_EFFORTS], keyConfigured: aiKeyConfigured() };
  },
});

type AiInput = { enabled: boolean; model: string; effort: string; dailyLimit: number; guidance: string };

function cleanAiConfig(args: AiInput): AiInput {
  if (!(AI_MODELS as readonly string[]).includes(args.model)) throw new ConvexError("Choose one of the listed models.");
  if (!(AI_EFFORTS as readonly string[]).includes(args.effort)) throw new ConvexError("Choose low, medium or high effort.");
  if (!Number.isInteger(args.dailyLimit) || args.dailyLimit < 1 || args.dailyLimit > 500) throw new ConvexError("Daily limit must be 1–500 messages.");
  const guidance = args.guidance.trim();
  if (guidance.length > 2000) throw new ConvexError("Guidance must be at most 2,000 characters.");
  return { ...args, guidance };
}

async function saveAiConfig(ctx: MutationCtx, args: AiInput, adminId?: Id<"users">) {
  const value = cleanAiConfig(args);
  await writeConfigRow(ctx, "ai.config", value, adminId);
  await logAudit(ctx, {
    adminId,
    action: "ai.config_updated",
    targetType: "settings",
    metadata: { enabled: value.enabled, model: value.model, effort: value.effort, dailyLimit: value.dailyLimit, guidanceChars: value.guidance.length, via: adminId ? "dashboard" : "cli" },
  });
}

export const updateAiConfig = mutation({
  args: { enabled: v.boolean(), model: v.string(), effort: v.string(), dailyLimit: v.number(), guidance: v.string() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "ai.manage");
    await saveAiConfig(ctx, args, admin._id);
  },
});

/**
 * Command-line only (there is no dashboard screen for this): change the AI
 * matchmaker settings. Omitted fields keep their current value. Example:
 *   npx convex run --prod telegram/admin:cliSetAiConfig '{"enabled":false}'
 */
export const cliSetAiConfig = internalMutation({
  args: { enabled: v.optional(v.boolean()), model: v.optional(v.string()), effort: v.optional(v.string()), dailyLimit: v.optional(v.number()), guidance: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const current = await getAiConfig(ctx);
    const next = { ...current, ...Object.fromEntries(Object.entries(args).filter(([, x]) => x !== undefined)) } as AiInput;
    await saveAiConfig(ctx, next);
    return await getAiConfig(ctx);
  },
});

// ---------- AI safety review ----------

export const safetyEvents = query({
  args: { status: v.optional(v.union(v.literal("open"), v.literal("reviewed"), v.literal("actioned"))) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "reports.manage");
    const rows = await ctx.db.query("aiSafetyEvents").withIndex("by_status", (q) => q.eq("status", args.status ?? "open")).order("desc").take(200);
    return await Promise.all(
      rows.map(async (r) => ({
        _id: r._id,
        userId: r.userId ?? null,
        email: r.userId ? ((await ctx.db.get(r.userId))?.email ?? "(closed account)") : null,
        channel: r.channel,
        category: r.category,
        excerpt: r.excerpt,
        status: r.status,
        note: r.note ?? null,
        createdAt: r.createdAt,
      })),
    );
  },
});

export const resolveSafetyEvent = mutation({
  args: { eventId: v.id("aiSafetyEvents"), status: v.union(v.literal("reviewed"), v.literal("actioned"), v.literal("open")), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "reports.manage");
    const e = await ctx.db.get(args.eventId);
    if (!e) throw new ConvexError("Event not found.");
    await ctx.db.patch(e._id, { status: args.status, note: args.note?.trim().slice(0, 500) || undefined, reviewedBy: admin._id, reviewedAt: Date.now() });
    await logAudit(ctx, { adminId: admin._id, action: "ai.safety_event_updated", targetType: "ai_safety_event", targetId: e._id, metadata: { status: args.status } });
  },
});

// ---------- Webhook and commands ----------

export const setupCheck = internalQuery({
  args: {},
  handler: async (ctx) => {
    const admin = await requirePermission(ctx, "bot.manage");
    return { adminId: admin._id, settings: await getBotSettings(ctx) };
  },
});

export const cliSetupCheck = internalQuery({
  args: {},
  handler: async (ctx) => ({ settings: await getBotSettings(ctx) }),
});

export const recordSetup = internalMutation({
  args: { adminId: v.optional(v.id("users")), ok: v.boolean(), detail: v.string() },
  handler: async (ctx, a) => {
    await logAudit(ctx, { adminId: a.adminId, action: "telegram.webhook_setup", targetType: "settings", metadata: { ok: a.ok, detail: a.detail.slice(0, 200) } });
  },
});

const COMMANDS = {
  en: [
    ["start", "Main menu"],
    ["plans", "Plans and prices"],
    ["samples", "Sample profiles"],
    ["how", "How it works"],
    ["discover", "Browse profiles"],
    ["ai", "AI assistant"],
    ["membership", "Plans and your membership"],
    ["unlocks", "Your unlocked contacts"],
    ["report", "Report a profile"],
    ["settings", "Language, notifications, unlink"],
    ["help", "Help and safety"],
  ],
  am: [
    ["start", "ዋና ምናሌ"],
    ["plans", "እቅዶች እና ዋጋዎች"],
    ["samples", "ናሙና መገለጫዎች"],
    ["how", "እንዴት ይሰራል"],
    ["discover", "መገለጫዎችን ያስሱ"],
    ["ai", "AI አገናኝ"],
    ["membership", "እቅዶች እና አባልነትዎ"],
    ["unlocks", "የከፈቷቸው መገናኛዎች"],
    ["report", "መገለጫን ሪፖርት ያድርጉ"],
    ["settings", "ቋንቋ፣ ማሳወቂያዎች፣ ማላቀቅ"],
    ["help", "እገዛ እና ደህንነት"],
  ],
} as const;

type SetupResult = { ok: boolean; steps: { step: string; ok: boolean; detail?: string }[] };

/** Registers the webhook (with the secret token), bot commands (en + am) and the Mini App menu button. */
async function registerWebhook(ctx: ActionCtx, settings: { miniAppEnabled: boolean }, adminId?: Id<"users">): Promise<SetupResult> {
    const steps: { step: string; ok: boolean; detail?: string }[] = [];
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";
    const siteUrl = (process.env.CONVEX_SITE_URL ?? "").replace(/\/$/, "");
    if (!botConfigured()) throw new ConvexError("Set TELEGRAM_BOT_TOKEN in the Convex environment first.");
    if (secret.length < 16 || !/^[A-Za-z0-9_-]{16,256}$/.test(secret)) throw new ConvexError("Set TELEGRAM_WEBHOOK_SECRET (16–256 characters: letters, numbers, _ or -).");
    if (!siteUrl.startsWith("https://")) throw new ConvexError("CONVEX_SITE_URL must be an https URL.");
    const run = async (step: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
        steps.push({ step, ok: true });
      } catch (e) {
        steps.push({ step, ok: false, detail: e instanceof Error ? e.message.slice(0, 200) : "failed" });
      }
    };
    await run("setWebhook", () =>
      callTelegram("setWebhook", {
        url: `${siteUrl}/telegram/webhook`,
        secret_token: secret,
        allowed_updates: ["message", "callback_query", "pre_checkout_query", "my_chat_member"],
        max_connections: 40,
      }),
    );
    await run("setMyCommands (en)", () => callTelegram("setMyCommands", { commands: COMMANDS.en.map(([command, description]) => ({ command, description })) }));
    await run("setMyCommands (am)", () =>
      callTelegram("setMyCommands", { commands: COMMANDS.am.map(([command, description]) => ({ command, description })), language_code: "am" }),
    );
    const app = miniAppUrl();
    if (settings.miniAppEnabled && isPublicHttps(app)) {
      await run("setChatMenuButton", () => callTelegram("setChatMenuButton", { menu_button: { type: "web_app", text: "Open", web_app: { url: app } } }));
    } else {
      await run("setChatMenuButton", () => callTelegram("setChatMenuButton", { menu_button: { type: "commands" } }));
    }
    const ok = steps.every((s) => s.ok);
    await ctx.runMutation(internal.telegram.admin.recordSetup, { adminId, ok, detail: steps.map((s) => `${s.step}:${s.ok ? "ok" : "fail"}`).join(",") });
    return { ok, steps };
}

export const setup = action({
  args: {},
  handler: async (ctx): Promise<SetupResult> => {
    const { adminId, settings } = await ctx.runQuery(internal.telegram.admin.setupCheck, {});
    return await registerWebhook(ctx, settings, adminId as Id<"users">);
  },
});

/**
 * Command-line only: re-register the webhook, commands and Mini App button
 * (after deploying or changing the bot token). Example:
 *   npx convex run --prod telegram/admin:cliRegisterWebhook
 */
export const cliRegisterWebhook = internalAction({
  args: {},
  handler: async (ctx): Promise<SetupResult> => {
    const { settings } = await ctx.runQuery(internal.telegram.admin.cliSetupCheck, {});
    return await registerWebhook(ctx, settings);
  },
});

type WebhookInfo = {
  configured: boolean;
  url: string | null;
  /** Where this deployment receives updates. */
  expectedUrl: string;
  /** Telegram sends updates to this deployment. False means the bot stays silent until the webhook is registered. */
  matches: boolean;
  pending: number;
  lastError: string | null;
  lastErrorAt: number | null;
  /** The bot TELEGRAM_BOT_TOKEN belongs to (from getMe). Messages sent to any other bot never reach this site. */
  tokenBot: string | null;
  /** TELEGRAM_BOT_USERNAME, used for t.me links. */
  configuredBot: string | null;
  /** False when the token and TELEGRAM_BOT_USERNAME name different bots. */
  botMatches: boolean;
};

/** Webhook and bot identity, straight from Telegram. Never includes the token. */
async function botStatus(): Promise<WebhookInfo> {
  const expectedUrl = `${(process.env.CONVEX_SITE_URL ?? "").replace(/\/$/, "")}/telegram/webhook`;
  const configuredBot = botUsername();
  if (!botConfigured()) {
    return { configured: false, url: null, expectedUrl, matches: false, pending: 0, lastError: null, lastErrorAt: null, tokenBot: null, configuredBot, botMatches: false };
  }
  const [me, info] = await Promise.all([
    callTelegram<{ username?: string } | true>("getMe", {}),
    callTelegram<{ url: string; pending_update_count: number; last_error_message?: string; last_error_date?: number }>("getWebhookInfo", {}),
  ]);
  const tokenBot = typeof me === "object" && me.username ? me.username : null;
  return {
    configured: !!info.url,
    url: info.url || null,
    expectedUrl,
    matches: !!info.url && info.url === expectedUrl,
    pending: info.pending_update_count ?? 0,
    lastError: info.last_error_message ?? null,
    lastErrorAt: info.last_error_date ? info.last_error_date * 1000 : null,
    tokenBot,
    configuredBot,
    botMatches: !tokenBot || !configuredBot || tokenBot.toLowerCase() === configuredBot.toLowerCase(),
  };
}

export const webhookInfo = action({
  args: {},
  handler: async (ctx): Promise<WebhookInfo> => {
    await ctx.runQuery(internal.telegram.admin.setupCheck, {});
    return await botStatus();
  },
});

/**
 * Command-line only: which bot the token belongs to and where Telegram sends its updates. Example:
 *   npx convex run --prod telegram/admin:cliBotStatus
 */
export const cliBotStatus = internalAction({
  args: {},
  handler: async (): Promise<WebhookInfo> => await botStatus(),
});
