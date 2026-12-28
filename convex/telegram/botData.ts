import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "../_generated/server";
import { canAccessPremium, getAccess, getMemberAccess, getSampleProfiles } from "../lib/access";
import { getBotSettings } from "../lib/botConfig";
import { ageFromDob } from "../lib/dates";
import { currentPrice, liveDiscounts, pricePlan } from "../lib/discounts";
import { blockedProfileIds, discoverPage, filterOptionsFor, viewableProfile } from "../lib/discovery";
import { isLocale, localeFromLanguageCode, type Locale } from "../lib/i18n";
import { categoryOf, publicPhotoUrls } from "../lib/profiles";
import { getSettings } from "../lib/settings";
import { createReport, toggleBlock, toggleFavorite } from "../lib/social";
import { getCreditsForSubscription } from "../lib/subscriptions";
import { linkedUser, maskEmail, removeLink } from "../lib/telegram/accounts";
import { ageBandRange } from "../lib/telegram/callbacks";
import { bumpStat, markActive, type TelegramMetric } from "../lib/telegram/stats";
import { TIER_LABEL, describeAccess } from "../lib/tiers";
import { contactIsShareable, findUnlock, getContactRow, performUnlock, unlockHistory } from "../lib/unlock";
import { reportReason } from "../lib/validators";
import { planTierOf } from "../lib/access";
import { activeAccounts } from "../paymentAccounts";
import { openPaymentFor, startPayment, submitProofFor } from "../payments";
import { validateUploadedImages } from "../lib/storage";
import { stripUnlockCounts } from "../lib/planFeatures";

/**
 * Data access for the Telegram bot. Every function takes the Telegram user id
 * from the authenticated webhook (never from message text) and resolves the
 * linked website account, then calls the same cores as the website. Unlinked
 * Telegram users get exactly what an anonymous website visitor gets.
 */

const DISCOVER_PAGE = 10;
const QUEUE_MAX = 60;

async function stateOf(ctx: QueryCtx, telegramUserId: string) {
  return await ctx.db
    .query("telegramChatState")
    .withIndex("by_telegram", (q) => q.eq("telegramUserId", telegramUserId))
    .unique();
}

async function ensureState(ctx: MutationCtx, telegramUserId: string, languageCode?: string) {
  const s = await stateOf(ctx, telegramUserId);
  if (s) return s;
  const id = await ctx.db.insert("telegramChatState", {
    telegramUserId,
    locale: localeFromLanguageCode(languageCode),
    mode: "menu",
    recentProfileIds: [],
    updatedAt: Date.now(),
  });
  return (await ctx.db.get(id))!;
}

/** The linked user, also requiring the 21+ confirmation. Throws coded errors the bot turns into messages. */
async function requireLinked(ctx: QueryCtx, telegramUserId: string) {
  const linked = await linkedUser(ctx, telegramUserId);
  if (!linked) throw new ConvexError({ code: "LINK_REQUIRED", message: "Link your account first." });
  if (!linked.user.adultConfirmedAt) throw new ConvexError({ code: "ADULT_REQUIRED", message: "Please confirm you are 21 or older." });
  return linked;
}

/** Everything the bot needs to route an update. Records activity. */
export const begin = internalMutation({
  args: { telegramUserId: v.string(), languageCode: v.optional(v.string()), kind: v.union(v.literal("command"), v.literal("callback"), v.literal("text"), v.literal("other")) },
  handler: async (ctx, a) => {
    const state = await ensureState(ctx, a.telegramUserId, a.languageCode);
    await markActive(ctx, a.telegramUserId);
    const metric: Partial<Record<typeof a.kind, TelegramMetric>> = { command: "commands", callback: "callbacks" };
    if (metric[a.kind]) await bumpStat(ctx, metric[a.kind]!);
    const linked = await linkedUser(ctx, a.telegramUserId);
    if (linked) await ctx.db.patch(linked.account._id, { lastSeenAt: Date.now(), ...(linked.account.botBlocked ? { botBlocked: false } : {}) });
    const settings = await getBotSettings(ctx);
    const { supportEmail } = await getSettings(ctx);
    return {
      locale: (linked?.account.locale ?? state.locale) as Locale,
      mode: state.mode,
      pendingReport: state.pendingReport ?? null,
      recentProfileIds: state.recentProfileIds,
      settings,
      supportEmail,
      linked: linked
        ? {
            userId: linked.user._id,
            email: maskEmail(linked.user.email),
            adult: !!linked.user.adultConfirmedAt,
            notifications: linked.account.notifications,
            role: linked.user.role ?? "customer",
          }
        : null,
    };
  },
});

export const setMode = internalMutation({
  args: { telegramUserId: v.string(), mode: v.union(v.literal("menu"), v.literal("report_note")) },
  handler: async (ctx, a) => {
    const s = await ensureState(ctx, a.telegramUserId);
    await ctx.db.patch(s._id, {
      mode: a.mode,
      ...(a.mode !== "report_note" ? { pendingReport: undefined } : {}),
      pendingReceipt: undefined,
      updatedAt: Date.now(),
    });
  },
});

export const setLocale = internalMutation({
  args: { telegramUserId: v.string(), locale: v.union(v.literal("en"), v.literal("am")) },
  handler: async (ctx, a) => {
    const s = await ensureState(ctx, a.telegramUserId);
    await ctx.db.patch(s._id, { locale: a.locale, updatedAt: Date.now() });
    const linked = await linkedUser(ctx, a.telegramUserId);
    if (linked && isLocale(a.locale)) await ctx.db.patch(linked.account._id, { locale: a.locale });
  },
});

export const toggleNotifications = internalMutation({
  args: { telegramUserId: v.string() },
  handler: async (ctx, a) => {
    const { account } = await requireLinked(ctx, a.telegramUserId);
    await ctx.db.patch(account._id, { notifications: !account.notifications });
    return !account.notifications;
  },
});

export const confirmAdult = internalMutation({
  args: { telegramUserId: v.string() },
  handler: async (ctx, a) => {
    const linked = await linkedUser(ctx, a.telegramUserId);
    if (!linked) throw new ConvexError({ code: "LINK_REQUIRED", message: "Link your account first." });
    if (!linked.user.adultConfirmedAt) await ctx.db.patch(linked.user._id, { adultConfirmedAt: Date.now() });
  },
});

export const unlinkFromBot = internalMutation({
  args: { telegramUserId: v.string() },
  handler: async (ctx, a) => {
    const linked = await linkedUser(ctx, a.telegramUserId);
    if (!linked) return false;
    return await removeLink(ctx, linked.user._id, { adminId: linked.user._id, reason: "user_request_bot" });
  },
});

// ---------- Discover ----------

/** Card data for one profile. Public fields only; null when the viewer may not see it. */
async function cardFor(ctx: QueryCtx, viewer: Doc<"users"> | null, profileId: Id<"profiles">) {
  const access = await getAccess(ctx, viewer);
  const p = await viewableProfile(ctx, access, await ctx.db.get(profileId));
  if (!p) return null;
  if (viewer && (await blockedProfileIds(ctx, viewer)).has(p._id)) return null;
  const member = viewer ? await getMemberAccess(ctx, viewer) : null;
  const [photo] = await publicPhotoUrls(ctx, p, 1);
  return {
    profileId: p._id,
    name: p.displayName,
    age: ageFromDob(p.dateOfBirth),
    city: p.city,
    area: p.approximateLocation ?? null,
    bio: p.bio,
    interests: p.interests,
    languages: p.languages,
    intentions: p.datingIntentions,
    verified: p.verificationStatus === "verified",
    category: TIER_LABEL[categoryOf(p)],
    photoUrl: photo ?? null,
    isFavorite: viewer
      ? !!(await ctx.db.query("favorites").withIndex("by_user_profile", (q) => q.eq("userId", viewer._id).eq("profileId", p._id)).first())
      : false,
    unlocked: viewer ? !!(await findUnlock(ctx, viewer._id, p._id)) : false,
    covered: member ? canAccessPremium(member, p) : false,
  };
}
export type BotCard = NonNullable<Awaited<ReturnType<typeof cardFor>>>;

export const card = internalQuery({
  args: { telegramUserId: v.string(), profileId: v.string() },
  handler: async (ctx, a) => {
    const id = ctx.db.normalizeId("profiles", a.profileId);
    if (!id) return null;
    return await cardFor(ctx, (await linkedUser(ctx, a.telegramUserId))?.user ?? null, id);
  },
});

/** The free sample profiles, the same ones the homepage shows, as bot cards (blurred photos only). */
export const samples = internalQuery({
  args: { telegramUserId: v.string() },
  handler: async (ctx, a): Promise<BotCard[]> => {
    const viewer = (await linkedUser(ctx, a.telegramUserId))?.user ?? null;
    const cards = await Promise.all((await getSampleProfiles(ctx)).map((p) => cardFor(ctx, viewer, p._id)));
    return cards.filter((c): c is BotCard => !!c);
  },
});

export const noteViewed = internalMutation({
  args: { telegramUserId: v.string(), profileId: v.id("profiles") },
  handler: async (ctx, a) => {
    const s = await ensureState(ctx, a.telegramUserId);
    const recent = [a.profileId, ...s.recentProfileIds.filter((x) => x !== a.profileId)].slice(0, 8);
    await ctx.db.patch(s._id, { recentProfileIds: recent, updatedAt: Date.now() });
    await bumpStat(ctx, "discover_views");
  },
});

/**
 * Moves through discovery results. Pages are fetched with the same
 * `discoverPage` the website uses (same access rules and filters), and the
 * position is kept in chat state.
 */
export const step = internalMutation({
  args: { telegramUserId: v.string(), direction: v.union(v.literal("next"), v.literal("prev"), v.literal("reset")) },
  handler: async (ctx, a): Promise<{ kind: "card"; card: BotCard; index: number; samplesOnly: boolean } | { kind: "end" | "empty" | "start"; samplesOnly: boolean }> => {
    const s = await ensureState(ctx, a.telegramUserId);
    const viewer = (await linkedUser(ctx, a.telegramUserId))?.user ?? null;
    const d =
      a.direction === "reset" || !s.discover
        ? { cursor: null, isDone: false, queue: [] as Id<"profiles">[], seen: -1, city: s.discover?.city, ageBand: s.discover?.ageBand, intention: s.discover?.intention }
        : { ...s.discover };
    let samplesOnly = false;
    let index = a.direction === "prev" ? d.seen - 1 : d.seen + 1;
    if (index < 0) {
      await ctx.db.patch(s._id, { discover: { ...d, seen: -1 }, updatedAt: Date.now() });
      return { kind: "start", samplesOnly };
    }
    // Fetch more until there is a card at `index`, the results end, or we give up.
    for (let attempts = 0; index >= d.queue.length && !d.isDone && attempts < 5; attempts++) {
      const res = await discoverPage(
        ctx,
        viewer,
        { city: d.city, ...ageBandRange(d.ageBand), datingIntentions: d.intention ? [d.intention] : undefined },
        { cursor: d.cursor, numItems: DISCOVER_PAGE },
      ).catch((e: unknown) => {
        // Advanced filters need the perk; drop the intention filter if the plan changed.
        if (e instanceof ConvexError && (e.data as { code?: string })?.code === "PLAN_REQUIRED") {
          d.intention = undefined;
          return null;
        }
        // A saved cursor can go stale (e.g. it predates an index change): start over once.
        // Profiles already in the queue are skipped below, so nothing is shown twice.
        if (d.cursor) {
          d.cursor = null;
          return null;
        }
        throw e;
      });
      if (!res) continue;
      samplesOnly = res.samplesOnly;
      d.queue.push(...res.page.map((p) => p._id).filter((id) => !d.queue.includes(id)));
      d.cursor = res.isDone ? null : res.continueCursor;
      d.isDone = res.isDone;
    }
    // Keep the queue bounded.
    if (d.queue.length > QUEUE_MAX) {
      const drop = d.queue.length - QUEUE_MAX;
      d.queue = d.queue.slice(drop);
      index = Math.max(0, index - drop);
    }
    // Skip profiles that stopped being viewable since they were queued.
    while (index < d.queue.length) {
      const c = await cardFor(ctx, viewer, d.queue[index]);
      if (c) {
        await ctx.db.patch(s._id, { discover: { ...d, seen: index }, updatedAt: Date.now() });
        return { kind: "card", card: c, index, samplesOnly };
      }
      index += a.direction === "prev" ? -1 : 1;
      if (index < 0) break;
    }
    await ctx.db.patch(s._id, { discover: { ...d, seen: Math.min(index, d.queue.length) }, updatedAt: Date.now() });
    return { kind: d.queue.length === 0 ? "empty" : "end", samplesOnly };
  },
});

export const filterChoices = internalQuery({
  args: { telegramUserId: v.string() },
  handler: async (ctx, a) => {
    const viewer = (await linkedUser(ctx, a.telegramUserId))?.user ?? null;
    const options = await filterOptionsFor(ctx, viewer);
    const sub = viewer ? (await getMemberAccess(ctx, viewer)).subscription : null;
    const s = await stateOf(ctx, a.telegramUserId);
    return {
      cities: options.cities.slice(0, 12),
      intentions: options.datingIntentions.slice(0, 8),
      advanced: !!sub?.advancedFilters,
      current: { city: s?.discover?.city ?? null, ageBand: s?.discover?.ageBand ?? null, intention: s?.discover?.intention ?? null },
      samplesOnly: !viewer || !sub,
    };
  },
});

export const setFilter = internalMutation({
  args: {
    telegramUserId: v.string(),
    city: v.optional(v.union(v.string(), v.null())),
    ageBand: v.optional(v.union(v.string(), v.null())),
    intention: v.optional(v.union(v.string(), v.null())),
    reset: v.optional(v.boolean()),
  },
  handler: async (ctx, a) => {
    const s = await ensureState(ctx, a.telegramUserId);
    const cur = s.discover;
    const next = {
      cursor: null,
      isDone: false,
      queue: [] as Id<"profiles">[],
      seen: -1,
      city: a.reset ? undefined : a.city === undefined ? cur?.city : (a.city ?? undefined),
      ageBand: a.reset ? undefined : a.ageBand === undefined ? cur?.ageBand : (a.ageBand ?? undefined),
      intention: a.reset ? undefined : a.intention === undefined ? cur?.intention : (a.intention ?? undefined),
    };
    await ctx.db.patch(s._id, { discover: next, updatedAt: Date.now() });
  },
});

// ---------- Unlock, favorites, block, report ----------

export const unlockPreview = internalQuery({
  args: { telegramUserId: v.string(), profileId: v.id("profiles") },
  handler: async (ctx, a) => {
    const { user } = await requireLinked(ctx, a.telegramUserId);
    const access = await getAccess(ctx, user);
    const p = await viewableProfile(ctx, access, await ctx.db.get(a.profileId));
    if (!p) return { kind: "unavailable" as const };
    const member = await getMemberAccess(ctx, user);
    const unlocked = !!(await findUnlock(ctx, user._id, p._id));
    const contact = await getContactRow(ctx, p._id);
    if (!contactIsShareable(contact)) return { kind: "contactUnavailable" as const, name: p.displayName };
    if (!member.subscription) return { kind: "noSubscription" as const, name: p.displayName };
    if (!canAccessPremium(member, p)) return { kind: "tierRequired" as const, name: p.displayName, tier: TIER_LABEL[categoryOf(p)] };
    if (unlocked) return { kind: "free" as const, name: p.displayName };
    const credits = await getCreditsForSubscription(ctx, member.subscription._id);
    if (!credits || credits.remainingCredits <= 0) return { kind: "noCredits" as const, name: p.displayName };
    return { kind: "confirm" as const, name: p.displayName, remaining: credits.remainingCredits };
  },
});

/** Unlocks through the shared core (same credits as the website). Source: telegram_bot. */
export const unlock = internalMutation({
  args: { telegramUserId: v.string(), profileId: v.id("profiles") },
  handler: async (ctx, a) => {
    const { user } = await requireLinked(ctx, a.telegramUserId);
    const res = await performUnlock(ctx, user, a.profileId, "telegram_bot");
    if (!res.alreadyUnlocked) await bumpStat(ctx, "unlocks_bot");
    const p = await ctx.db.get(a.profileId);
    return { ...res, name: p?.displayName ?? "" };
  },
});

export const toggleFav = internalMutation({
  args: { telegramUserId: v.string(), profileId: v.id("profiles") },
  handler: async (ctx, a) => await toggleFavorite(ctx, (await requireLinked(ctx, a.telegramUserId)).user, a.profileId),
});

export const block = internalMutation({
  args: { telegramUserId: v.string(), profileId: v.id("profiles") },
  handler: async (ctx, a) => {
    const blocked = await toggleBlock(ctx, (await requireLinked(ctx, a.telegramUserId)).user, a.profileId);
    return { blocked, name: (await ctx.db.get(a.profileId))?.displayName ?? "" };
  },
});

export const startReport = internalMutation({
  args: { telegramUserId: v.string(), profileId: v.id("profiles"), reason: reportReason },
  handler: async (ctx, a) => {
    await requireLinked(ctx, a.telegramUserId);
    const s = await ensureState(ctx, a.telegramUserId);
    await ctx.db.patch(s._id, { mode: "report_note", pendingReport: { profileId: a.profileId, reason: a.reason }, updatedAt: Date.now() });
  },
});

export const finishReport = internalMutation({
  args: { telegramUserId: v.string(), note: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const s = await ensureState(ctx, a.telegramUserId);
    const pending = s.pendingReport;
    await ctx.db.patch(s._id, { mode: "menu", pendingReport: undefined, updatedAt: Date.now() });
    if (!pending) return { ok: false as const, code: "NONE" };
    const { user } = await requireLinked(ctx, a.telegramUserId);
    try {
      await createReport(ctx, user, { profileId: pending.profileId, reason: pending.reason, description: a.note }, "telegram_bot");
      return { ok: true as const, code: null };
    } catch (e) {
      const code = e instanceof ConvexError ? ((e.data as { code?: string })?.code ?? "ERROR") : "ERROR";
      return { ok: false as const, code };
    }
  },
});

export const reportTargets = internalQuery({
  args: { telegramUserId: v.string() },
  handler: async (ctx, a) => {
    const s = await stateOf(ctx, a.telegramUserId);
    const out: { profileId: Id<"profiles">; name: string }[] = [];
    for (const id of s?.recentProfileIds ?? []) {
      const p = await ctx.db.get(id);
      if (p) out.push({ profileId: p._id, name: p.displayName });
    }
    return out;
  },
});

export const profileName = internalQuery({
  args: { profileId: v.id("profiles") },
  handler: async (ctx, a) => (await ctx.db.get(a.profileId))?.displayName ?? "",
});

// ---------- Membership and unlock history ----------

export const membership = internalQuery({
  args: { telegramUserId: v.string() },
  handler: async (ctx, a) => {
    const linked = await linkedUser(ctx, a.telegramUserId);
    const member = linked ? await getMemberAccess(ctx, linked.user) : null;
    const credits = member?.subscription ? await getCreditsForSubscription(ctx, member.subscription._id) : null;
    const live = await liveDiscounts(ctx);
    const plans = (await ctx.db.query("plans").withIndex("by_active_order", (q) => q.eq("isActive", true)).collect())
      .map((p) => ({ p, tier: planTierOf(p) }))
      .filter((x) => x.tier)
      .sort((x, y) => ["VIP", "VVIP", "SUPER_VVIP"].indexOf(x.tier!) - ["VIP", "VVIP", "SUPER_VVIP"].indexOf(y.tier!))
      .map(({ p }) => ({
        _id: p._id,
        code: p.code,
        name: p.name,
        ...pricePlan(p, live),
        currency: p.currency,
        credits: p.contactAllowance,
        interval: p.billingInterval,
        features: stripUnlockCounts(p.features),
        isPopular: p.isPopular,
        description: p.description ?? null,
        access: describeAccess(planTierOf(p)),
      }));
    return {
      linked: !!linked,
      subscription: member?.subscription
        ? {
            planName: member.subscription.planName,
            remaining: credits?.remainingCredits ?? 0,
            total: credits?.totalCredits ?? 0,
            periodEnd: member.subscription.currentPeriodEnd,
            access: describeAccess(member.tier),
          }
        : null,
      plans,
    };
  },
});

/** Unlock history without contact details (shown only on request via `unlock`). */
export const unlocks = internalQuery({
  args: { telegramUserId: v.string() },
  handler: async (ctx, a) => {
    const { user } = await requireLinked(ctx, a.telegramUserId);
    const rows = await unlockHistory(ctx, user, 15);
    return rows.map((r) => ({ profileId: r.profileId, name: r.displayName, city: r.city, unlockedAt: r.unlockedAt, locked: r.locked, hasContact: !!r.contact }));
  },
});

// ---------- Manual payments (Telebirr / bank) ----------

/** Active payment accounts in display order. The bot addresses them by index. */
export const paymentAccounts = internalQuery({
  args: {},
  handler: async (ctx) =>
    (await activeAccounts(ctx)).map((a) => ({
      label: a.label,
      accountName: a.accountName,
      accountNumber: a.accountNumber,
      instructions: a.instructions ?? null,
    })),
});

/**
 * Starts (or reuses) the linked user's manual payment for a plan, exactly
 * like website checkout. Returns the payment code the user pays against.
 */
export const startManualPayment = internalMutation({
  args: { telegramUserId: v.string(), planId: v.id("plans") },
  handler: async (ctx, a) => {
    const { user } = await requireLinked(ctx, a.telegramUserId);
    const plan = await ctx.db.get(a.planId);
    if (!plan || !plan.isActive) throw new ConvexError({ code: "NOT_AVAILABLE", message: "This plan is not available." });
    if ((await activeAccounts(ctx)).length === 0) throw new ConvexError({ code: "PAYMENTS_DISABLED", message: "Payments are not available yet." });
    const p = await startPayment(ctx, user, plan, { provider: "manual", amount: (await currentPrice(ctx, plan)).price, currency: plan.currency });
    return { reference: p.reference, planName: plan.name, amount: p.amount, currency: p.currency, interval: plan.billingInterval };
  },
});

/** "Send Receipt": the next photo in this chat is the receipt for `reference`, paid to account #`accountIndex`. */
export const beginReceipt = internalMutation({
  args: { telegramUserId: v.string(), reference: v.string(), accountIndex: v.number() },
  handler: async (ctx, a) => {
    const { user } = await requireLinked(ctx, a.telegramUserId);
    try {
      await openPaymentFor(ctx, user, a.reference);
    } catch {
      return { ok: false as const };
    }
    const account = (await activeAccounts(ctx))[a.accountIndex];
    if (!account) return { ok: false as const };
    const s = await ensureState(ctx, a.telegramUserId);
    await ctx.db.patch(s._id, { mode: "receipt_photo", pendingReport: undefined, pendingReceipt: { reference: a.reference, accountId: account._id }, updatedAt: Date.now() });
    return { ok: true as const };
  },
});

/** Stores the uploaded receipt image and asks for the transaction ID next. */
export const setReceiptPhoto = internalMutation({
  args: { telegramUserId: v.string(), storageId: v.id("_storage") },
  handler: async (ctx, a) => {
    const s = await stateOf(ctx, a.telegramUserId);
    if (!s?.pendingReceipt || s.mode !== "receipt_photo") {
      await ctx.storage.delete(a.storageId);
      return { ok: false as const, message: null };
    }
    try {
      await validateUploadedImages(ctx, [a.storageId]);
    } catch (e) {
      return { ok: false as const, message: e instanceof ConvexError && typeof e.data === "string" ? e.data : null };
    }
    const old = s.pendingReceipt.proofStorageId;
    if (old && old !== a.storageId) await ctx.storage.delete(old);
    await ctx.db.patch(s._id, { mode: "receipt_ref", pendingReceipt: { ...s.pendingReceipt, proofStorageId: a.storageId }, updatedAt: Date.now() });
    return { ok: true as const, message: null };
  },
});

/**
 * Submits the receipt and transaction ID into the admin review queue, through
 * the same code path as website checkout. On a fixable problem (bad or reused
 * transaction ID) the chat stays in receipt_ref mode so the user can retry.
 */
export const submitReceipt = internalMutation({
  args: { telegramUserId: v.string(), transactionRef: v.string(), payerName: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const { user } = await requireLinked(ctx, a.telegramUserId);
    const s = await stateOf(ctx, a.telegramUserId);
    const pending = s?.pendingReceipt;
    if (!s || !pending?.proofStorageId || s.mode !== "receipt_ref") return { ok: false as const, retry: false, message: null };
    try {
      await submitProofFor(ctx, user, {
        reference: pending.reference,
        storageId: pending.proofStorageId,
        transactionRef: a.transactionRef,
        payerName: a.payerName,
        accountId: pending.accountId,
      });
    } catch (e) {
      const message = e instanceof ConvexError && typeof e.data === "string" ? e.data : null;
      // A bad transaction ID can be corrected; anything else ends this receipt.
      const retry = !!message && /transaction ID/i.test(message);
      if (!retry) await ctx.db.patch(s._id, { mode: "menu", pendingReceipt: undefined, updatedAt: Date.now() });
      return { ok: false as const, retry, message };
    }
    await ctx.db.patch(s._id, { mode: "menu", pendingReceipt: undefined, updatedAt: Date.now() });
    return { ok: true as const, retry: false, message: null, reference: pending.reference };
  },
});
