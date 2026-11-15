/**
 * Shared helpers for backend tests. All data created here is test-only and
 * lives in convex-test's in-memory database.
 */
import { convexTest } from "convex-test";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { BLUR_VERSION, type Photo } from "./lib/photos";
import type { MembershipTier } from "./lib/tiers";
import schema from "./schema";
import { modules } from "./test.setup";

export const TEST_SITE_URL = "https://test-deployment.convex.site";

export function setup() {
  process.env.SITE_URL = "http://localhost:3000";
  process.env.CONVEX_SITE_URL = TEST_SITE_URL;
  process.env.IMAGE_SIGNING_SECRET = "test-image-signing-secret-0123456789";
  return convexTest(schema, modules);
}
export type T = ReturnType<typeof setup>;
export type As = ReturnType<T["withIdentity"]>;

export async function createUser(
  t: T,
  opts: { email: string; role?: "customer" | "moderator" | "admin" | "super_admin"; name?: string },
) {
  const id = await t.run(async (ctx) =>
    ctx.db.insert("users", { email: opts.email, name: opts.name ?? "Test User", role: opts.role ?? "customer", status: "active" }),
  );
  return { id, as: t.withIdentity({ subject: `${id}|test-session`, issuer: "test" }) };
}

/** The three membership plans: VIP (3 unlocks), VVIP (10), Super VVIP (30). */
export async function seedPlans(t: T) {
  await t.run(async (ctx) => {
    const now = Date.now();
    const base = { currency: "ETB", billingInterval: "month" as const, isActive: true, isPopular: false, features: [], updatedAt: now };
    await ctx.db.insert("plans", { ...base, name: "VIP", code: "vip", tier: "VIP", price: 99, contactAllowance: 3, displayOrder: 1, perks: { advancedFilters: false, prioritySupport: false } });
    await ctx.db.insert("plans", { ...base, name: "VVIP", code: "vvip", tier: "VVIP", price: 199, contactAllowance: 10, displayOrder: 2, isPopular: true, perks: { advancedFilters: true, prioritySupport: true } });
    await ctx.db.insert("plans", { ...base, name: "Super VVIP", code: "super-vvip", tier: "SUPER_VVIP", price: 349, contactAllowance: 30, displayOrder: 3, perks: { advancedFilters: true, prioritySupport: true } });
    await ctx.db.insert("paymentAccounts", { label: "Test Bank", accountName: "Meethabesha", accountNumber: "1000123456789", isActive: true, displayOrder: 1, updatedAt: now });
  });
  const plans = await t.query(api.plans.listActive, {});
  const id = (code: string) => plans.find((p) => p.code === code)!._id;
  return { vip: id("vip"), vvip: id("vvip"), superVvip: id("super-vvip") };
}

export async function insertProfile(
  t: T,
  createdBy: Id<"users">,
  opts: {
    name?: string;
    dob?: string;
    status?: "draft" | "published" | "hidden" | "archived";
    consent?: "granted" | "pending" | "revoked" | "not_requested";
    phone?: string;
    city?: string;
    /** Free sample, visible to everyone. */
    featured?: boolean;
    /** Membership category; unset (with no legacy tier) counts as VIP. */
    category?: MembershipTier;
    /** Legacy plan-code tier, for profiles saved before categories existed. */
    tier?: string;
    /** Discovery pin (see lib/profiles.ts placementOf); null leaves it unset, as on rows from before pins. */
    listRank?: number | null;
    /** Defaults to now. */
    publishedAt?: number;
  } = {},
) {
  return await t.run(async (ctx) => {
    const now = Date.now();
    const id = await ctx.db.insert("profiles", {
      displayName: opts.name ?? "Test Profile",
      dateOfBirth: opts.dob ?? "1995-05-05",
      city: opts.city ?? "Addis Ababa",
      bio: "Test bio",
      interests: ["Music"],
      languages: ["Amharic"],
      datingIntentions: ["Friendship"],
      photos: [],
      verificationStatus: "verified",
      publicationStatus: opts.status ?? "published",
      publishedAt: opts.publishedAt ?? now,
      featured: opts.featured ?? false,
      listRank: opts.listRank === null ? undefined : (opts.listRank ?? 0),
      category: opts.category,
      tier: opts.tier,
      searchText: `${(opts.name ?? "Test Profile").toLowerCase()} test bio`,
      createdBy,
      createdAt: now,
      updatedAt: now,
    });
    const consent = opts.consent ?? "granted";
    await ctx.db.insert("privateContacts", {
      profileId: id,
      phone: opts.phone ?? "+251911000111",
      whatsapp: "+251911000111",
      consentStatus: consent,
      consentSource: consent === "granted" ? "Signed consent form" : undefined,
      consentDate: consent === "granted" ? "2026-01-01" : undefined,
      photoConsent: true,
      ageVerifiedAt: now,
      ageVerificationMethod: "ID document",
      updatedAt: now,
    });
    return id;
  });
}

/** Stores a tiny, unique file in test storage, as an upload would. */
export async function storeTestImage(t: T, type = "image/png") {
  const unique = new TextEncoder().encode(crypto.randomUUID()); // test storage URLs are content-addressed
  return await t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), unique], { type })));
}

/** Gives a profile photos directly (any photo state, e.g. legacy browser-blurred or quarantined). */
export async function setPhotos(t: T, profileId: Id<"profiles">, photos: Photo[]) {
  await t.run((ctx) => ctx.db.patch(profileId, { photos }));
}

/** Adds one photo with a server-made blurred derivative (as the pipeline leaves it) and returns both storage ids. */
export async function addPhotoPair(t: T, profileId: Id<"profiles">) {
  const [original, blurred] = [await storeTestImage(t), await storeTestImage(t)];
  await t.run(async (ctx) => {
    const p = (await ctx.db.get(profileId))!;
    const photo: Photo = { storageId: original, blurredStorageId: blurred, status: "ready", blurVersion: BLUR_VERSION, attempt: 1, faces: 1, processedAt: Date.now() };
    await ctx.db.patch(profileId, { photos: [...p.photos, photo] });
  });
  return { original, blurred };
}

/** Pipeline jobs scheduled so far: [profileId, storageId, attempt] of each pending processPhoto run. */
export async function scheduledPhotoJobs(t: T) {
  const jobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
  return jobs
    .filter((j) => j.name.includes("imaging/pipeline") && j.state.kind === "pending")
    .map((j) => j.args[0] as { profileId: Id<"profiles">; storageId: Id<"_storage">; attempt: number });
}

/** Simulates the server pipeline finishing a photo (the Node action itself is tested in imaging/engine.test.ts). */
export async function finishPhoto(
  t: T,
  job: { profileId: Id<"profiles">; storageId: Id<"_storage">; attempt: number },
  outcome: "ready" | "needs_review" | "failed",
) {
  const blurredStorageId = outcome === "ready" ? await storeTestImage(t, "image/jpeg") : undefined;
  await t.mutation(internal.photos.finishProcessing, { ...job, outcome, blurredStorageId, faces: outcome === "ready" ? 1 : undefined, error: outcome === "ready" ? undefined : "test" });
  return blurredStorageId;
}

/** The raw storage URL of a file — the kind of URL that must never reach customers. */
export async function rawStorageUrl(t: T, id: Id<"_storage">) {
  return await t.run((ctx) => ctx.storage.getUrl(id));
}

/** Reads (without verifying) what a signed `/img` URL grants: kind, profile, file, user, expiry. */
export function decodeImageUrl(url: string) {
  const token = new URL(url).searchParams.get("t") ?? "";
  const payload = token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
  const [, kind, profileId, storageId, userId, exp] = atob(payload + "===".slice((payload.length + 3) % 4)).split(":");
  return { kind, profileId, storageId: storageId as Id<"_storage">, userId, expiresAt: exp ? Number(exp) : null };
}

/** The storage ids that a list of signed URLs point at. */
export function storageIdsOf(urls: (string | null)[]) {
  return urls.map((u) => (u ? decodeImageUrl(u).storageId : null));
}

/** Requests a signed `/img` URL through the HTTP router, as a browser would. */
export async function fetchImage(t: T, url: string) {
  if (!url.startsWith(TEST_SITE_URL)) throw new Error(`Not an /img URL: ${url}`);
  return await t.fetch(url.slice(TEST_SITE_URL.length), { method: "GET" });
}

/** The ConvexError code a promise rejects with, or null if it resolves. */
export async function errorCode(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const data = (e as { data?: { code?: string } }).data;
    return data?.code ?? (e as Error).message ?? String(e);
  }
}

export async function getPayment(t: T, reference: string) {
  return (await t.run((ctx) => ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", reference)).unique()))!;
}

/** Uploads a receipt and submits proof for a started payment. */
export async function submitTestProof(t: T, as: As, reference: string, transactionRef = `TX-${reference}`) {
  const storageId = await storeTestImage(t);
  const [account] = await t.query(api.paymentAccounts.listActive, {});
  await as.mutation(api.payments.submitProof, { reference, storageId, transactionRef, accountId: account._id });
}

const reviewers = new WeakMap<T, As>();
/** An admin who reviews payment proofs in tests (created once per test database). */
export async function reviewer(t: T) {
  let r = reviewers.get(t);
  if (!r) {
    r = (await createUser(t, { email: "reviewer@test.local", role: "admin" })).as;
    reviewers.set(t, r);
  }
  return r;
}

/** Runs the full manual payment flow: start -> submit proof -> admin approves (or rejects). */
export async function subscribe(t: T, as: As, planId: Id<"plans">, outcome: "success" | "failed" = "success") {
  const { reference } = await as.mutation(api.payments.start, { planId });
  await submitTestProof(t, as, reference);
  const { _id: paymentId } = await getPayment(t, reference);
  const admin = await reviewer(t);
  if (outcome === "success") await admin.mutation(api.payments.approve, { paymentId });
  else await admin.mutation(api.payments.reject, { paymentId, reason: "Receipt does not match" });
  const { status } = await getPayment(t, reference);
  return { reference, paymentId, status };
}

/** Moves every subscription of `userId` past its end date (as if time had passed). */
export async function expireSubscriptions(t: T, userId: Id<"users">) {
  await t.run(async (ctx) => {
    for (const s of await ctx.db.query("subscriptions").withIndex("by_user", (q) => q.eq("userId", userId)).collect()) {
      await ctx.db.patch(s._id, { currentPeriodEnd: Date.now() - 1000 });
    }
  });
}

// ---------- Telegram and AI ----------

export const TEST_BOT_TOKEN = "123456789:TEST-bot-token-for-unit-tests";
export const TEST_WEBHOOK_SECRET = "test-webhook-secret-0123456789abcdef";

/** Configures the bot (token, webhook secret, username) for this test process. */
export function enableTelegram() {
  process.env.TELEGRAM_BOT_TOKEN = TEST_BOT_TOKEN;
  process.env.TELEGRAM_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
  process.env.TELEGRAM_BOT_USERNAME = "meethabesha_test_bot";
  process.env.SITE_URL = "https://meethabesha.test";
}

export type TgTestUser = { id: number; first_name?: string; username?: string; language_code?: string; is_bot?: boolean };

/** Mini App initData signed for the test bot, exactly as Telegram would sign it. */
export async function signInitData(user: TgTestUser, opts: { authDate?: number; botToken?: string; extra?: Record<string, string> } = {}) {
  const { initDataHash } = await import("./lib/telegram/initData");
  const fields: Record<string, string> = {
    auth_date: String(opts.authDate ?? Math.floor(Date.now() / 1000)),
    query_id: "AAHtest",
    user: JSON.stringify({ first_name: "Test", ...user }),
    ...opts.extra,
  };
  const hash = await initDataHash(fields, opts.botToken ?? TEST_BOT_TOKEN);
  return new URLSearchParams({ ...fields, hash }).toString();
}

export async function markAdult(t: T, userId: Id<"users">) {
  await t.run((ctx) => ctx.db.patch(userId, { adultConfirmedAt: Date.now() }));
}

/** Links Telegram through the real website flow: code -> bot claim -> website confirm. */
export async function linkTelegram(t: T, as: As, tg: TgTestUser) {
  const { startParam } = await as.mutation(api.telegram.linking.createLinkToken, {});
  const claim = await t.mutation(internal.telegram.linking.claimLinkToken, {
    token: startParam.slice("link_".length),
    telegramUser: { id: tg.id, first_name: tg.first_name ?? "Test", username: tg.username, language_code: tg.language_code },
  });
  if (claim.status !== "claimed") throw new Error(`claim failed: ${claim.status}`);
  const link = await as.query(api.telegram.linking.myLink, {});
  await as.mutation(api.telegram.linking.confirmLink, { tokenId: link.pending!.tokenId });
}

/** Signs in through the Telegram credentials provider and returns a client bound to that session. */
export async function telegramSignIn(t: T, tg: TgTestUser) {
  const res = await t.mutation(internal.telegram.auth.signInWithInitData, { initData: await signInitData(tg) });
  if (!res) return null;
  return { ...res, as: t.withIdentity({ subject: `${res.userId}|${res.sessionId}`, issuer: "test" }) };
}

export type FetchCall = { url: string; method: string; body: Record<string, unknown> | null; raw: string };

/**
 * Replaces global fetch. Telegram calls succeed (customizable per method);
 * Anthropic calls return the next canned Messages API response.
 */
export function stubFetch(opts: {
  telegram?: (method: string, body: Record<string, unknown>) => unknown;
  /** Return an error to make a Telegram call fail (e.g. { status: 500, description: "Internal" }). */
  telegramError?: (method: string, body: Record<string, unknown>) => { status: number; description: string } | null;
  /** WhatsApp Cloud API responses (default: accepted, with a fresh wamid). */
  whatsapp?: (body: Record<string, unknown>) => { status: number; json: unknown };
  anthropic?: Record<string, unknown>[];
} = {}) {
  const calls: FetchCall[] = [];
  const anthropicQueue = [...(opts.anthropic ?? [])];
  const fake = async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const raw = init?.body ? String(init.body) : input instanceof Request ? await input.text() : "";
    let body: Record<string, unknown> | null = null;
    try {
      body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    } catch {
      body = null;
    }
    calls.push({ url, method: url.split("/").pop()?.split("?")[0] ?? "", body, raw });
    if (url.startsWith("https://api.telegram.org/")) {
      const method = url.split("/").pop() ?? "";
      const err = opts.telegramError?.(method, body ?? {});
      if (err) return Response.json({ ok: false, error_code: err.status, description: err.description }, { status: err.status });
      return Response.json({ ok: true, result: opts.telegram?.(method, body ?? {}) ?? (method === "createInvoiceLink" ? "https://t.me/$invoice-test" : true) });
    }
    if (url.startsWith("https://graph.facebook.com/")) {
      const r = opts.whatsapp?.(body ?? {}) ?? {
        status: 200,
        json: { messaging_product: "whatsapp", contacts: [{ input: String(body?.to ?? ""), wa_id: "1" }], messages: [{ id: `wamid.${crypto.randomUUID()}` }] },
      };
      return Response.json(r.json, { status: r.status });
    }
    if (url.startsWith("https://api.anthropic.com/")) {
      const next = anthropicQueue.shift();
      if (!next) return Response.json({ type: "error", error: { type: "api_error", message: "no canned response" } }, { status: 500 });
      return Response.json(next, { headers: { "request-id": "req_test" } });
    }
    if (url.includes("resend.com")) return Response.json({ id: "email_test" });
    return new Response("not stubbed", { status: 404 });
  };
  globalThis.fetch = fake as typeof fetch;
  return calls;
}

/** A canned Messages API response. */
export function claudeMessage(content: Record<string, unknown>[], stop_reason: string = content.some((c) => c.type === "tool_use") ? "tool_use" : "end_turn") {
  return {
    id: `msg_${Math.random().toString(36).slice(2)}`,
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5 },
  };
}

export const telegramCalls = (calls: FetchCall[], method?: string) =>
  calls.filter((c) => c.url.startsWith("https://api.telegram.org/") && (!method || c.method === method));

/** A Telegram update as the webhook would schedule it. */
export function tgMessage(updateId: number, from: TgTestUser, text: string) {
  return {
    update_id: updateId,
    message: { message_id: updateId, from: { is_bot: false, first_name: "Test", ...from }, chat: { id: from.id, type: "private" }, date: Math.floor(Date.now() / 1000), text },
  };
}

export function tgCallback(updateId: number, from: TgTestUser, data: string) {
  return {
    update_id: updateId,
    callback_query: { id: `cb${updateId}`, from: { is_bot: false, first_name: "Test", ...from }, message: { message_id: 1, chat: { id: from.id, type: "private" } }, data },
  };
}

// ---------- Meeting requests ----------

export const TEST_MEETING_SECRET = "test-meeting-response-secret-0123456789abcdef";
export const TEST_WA_APP_SECRET = "test-whatsapp-app-secret-0123456789";
export const TEST_WA_VERIFY_TOKEN = "test-whatsapp-verify-token-0123456789";

/** Turns meeting requests on for this test process (token secret; links use SITE_URL). */
export function enableMeetings() {
  process.env.MEETING_RESPONSE_TOKEN_SECRET = TEST_MEETING_SECRET;
  delete process.env.MEETING_RESPONSE_BASE_URL;
}

export function enableWhatsApp() {
  process.env.WHATSAPP_ACCESS_TOKEN = "test-wa-access-token";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "1234567890";
  process.env.WHATSAPP_TEMPLATE_MEETING_REQUEST = "meeting_request";
  process.env.WHATSAPP_TEMPLATE_MEETING_UPDATE = "meeting_update";
  process.env.WHATSAPP_APP_SECRET = TEST_WA_APP_SECRET;
  process.env.WHATSAPP_VERIFY_TOKEN = TEST_WA_VERIFY_TOKEN;
}

export function disableWhatsApp() {
  for (const k of ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_TEMPLATE_MEETING_REQUEST", "WHATSAPP_TEMPLATE_MEETING_UPDATE", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"]) delete process.env[k];
}

/** Every day 09:00–21:00 Addis Ababa time, one-hour meetings, 30-minute buffer. */
export const OPEN_WEEK = {
  enabled: true,
  timezone: "Africa/Addis_Ababa",
  weeklyAvailability: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, startMin: 9 * 60, endMin: 21 * 60 })),
  blockedDates: [] as string[],
  slotDuration: 60,
  bufferDuration: 30,
  minNoticeHours: 24,
  maxAdvanceDays: 30,
  allowedTypes: ["public_place" as const, "video" as const, "other" as const],
};

/** Response token at the end of a /meeting/respond/<token> URL. */
export function tokenFromUrl(url: string) {
  return url.split("/meeting/respond/")[1] ?? "";
}
