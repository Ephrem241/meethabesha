import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { signWhatsAppPayload } from "./lib/whatsapp";
import {
  createUser,
  disableWhatsApp,
  enableMeetings,
  enableTelegram,
  enableWhatsApp,
  insertProfile,
  linkTelegram,
  markAdult,
  OPEN_WEEK,
  seedPlans,
  setup,
  stubFetch,
  subscribe,
  telegramCalls,
  tgMessage,
  TEST_WA_APP_SECRET,
  TEST_WA_VERIFY_TOKEN,
  type FetchCall,
  type T,
} from "./testHelpers.test-utils";

const realFetch = globalThis.fetch;
const OWNER_TG = { id: 9001, first_name: "Selam", language_code: "en" };
const OWNER_WA = "+251911000222";
let updateId = 1;

afterEach(() => {
  globalThis.fetch = realFetch;
  vi.useRealTimers();
  disableWhatsApp();
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
});

type Fail = { whatsapp?: { status: number; code: number } | null; telegram?: { status: number; description: string } | null };

/** A profile whose owner has WhatsApp (opted in) and/or Telegram (linked through the real bot flow). */
async function world(opts: { whatsapp?: boolean; telegram?: boolean } = {}) {
  const fail: Fail = {};
  const calls = stubFetch({
    whatsapp: () => (fail.whatsapp ? { status: fail.whatsapp.status, json: { error: { code: fail.whatsapp.code, message: "(#x) failure" } } } : { status: 200, json: { messages: [{ id: `wamid.${crypto.randomUUID()}` }] } }),
    telegramError: (method, body) => (fail.telegram && method === "sendMessage" && String(body.chat_id) === String(OWNER_TG.id) ? fail.telegram : null),
  });
  const t = setup();
  enableTelegram();
  enableMeetings();
  enableWhatsApp();
  const plans = await seedPlans(t);
  const admin = await createUser(t, { email: "admin@test.local", role: "admin", name: "Admin" });
  const profileId = await insertProfile(t, admin.id, { name: "Selam", category: "VIP" });
  await admin.as.mutation(api.meetingAdmin.saveAvailability, { profileId, ...OPEN_WEEK });
  if (opts.whatsapp ?? true) {
    await admin.as.mutation(api.meetingAdmin.setOwnerWhatsApp, { profileId, number: "+251 911 000 222" });
    await admin.as.mutation(api.meetingAdmin.recordWhatsAppOptIn, { profileId, source: "Agreed by phone call with staff on 2026-11-10" });
  }
  if (opts.telegram ?? true) await linkOwnerTelegram(t, admin.as, profileId);
  const member = await createUser(t, { email: "member@test.local", name: "Dawit" });
  await subscribe(t, member.as, plans.vip);
  return { t, admin, member, profileId, calls, fail };
}

async function linkOwnerTelegram(t: T, admin: Awaited<ReturnType<typeof createUser>>["as"], profileId: Id<"profiles">) {
  const { deepLink } = await admin.mutation(api.meetingAdmin.createOwnerTelegramLink, { profileId });
  const start = deepLink.split("?start=")[1];
  await t.action(internal.telegram.bot.processUpdate, { update: tgMessage(updateId++, OWNER_TG, `/start ${start}`) });
}

async function createRequest(w: Awaited<ReturnType<typeof world>>) {
  const info = await w.member.as.query(api.meetings.bookingInfo, { profileId: w.profileId });
  if (!info.ok) throw new Error(info.code);
  return (await w.member.as.mutation(api.meetings.create, { profileId: w.profileId, startAt: info.slots[0], meetingType: "public_place" })).requestId;
}

const notes = (t: T, requestId: Id<"meetingRequests">) =>
  t.run((ctx) => ctx.db.query("meetingNotifications").withIndex("by_request", (q) => q.eq("requestId", requestId)).collect());
const byChannel = async (t: T, requestId: Id<"meetingRequests">, kind = "new_request") =>
  Object.fromEntries((await notes(t, requestId)).filter((n) => n.kind === kind).map((n) => [n.channel, n]));
const waCalls = (calls: FetchCall[]) => calls.filter((c) => c.url.startsWith("https://graph.facebook.com/"));
const ownerTg = (calls: FetchCall[]) => telegramCalls(calls, "sendMessage").filter((c) => String(c.body?.chat_id) === String(OWNER_TG.id));

const lastMessage = (calls: FetchCall[]) => {
  const sent = telegramCalls(calls, "sendMessage");
  return sent[sent.length - 1];
};

/** Runs the deliveries scheduled right now (not retries scheduled for later). */
async function runDue(t: T) {
  vi.runOnlyPendingTimers();
  await t.finishInProgressScheduledFunctions();
}

describe("owner notifications: WhatsApp and Telegram are independent", () => {
  test("a WhatsApp failure does not stop Telegram; WhatsApp retries with backoff, then fails", async () => {
    vi.useFakeTimers();
    const w = await world();
    w.fail.whatsapp = { status: 500, code: 131000 };
    const requestId = await createRequest(w);
    await runDue(w.t);
    let rows = await byChannel(w.t, requestId);
    expect(rows.telegram).toMatchObject({ status: "sent", attempts: 1 });
    expect(rows.whatsapp).toMatchObject({ status: "retry_scheduled", attempts: 1 });
    expect(rows.whatsapp.nextRetryAt! - Date.now()).toBeGreaterThan(50_000);
    expect(ownerTg(w.calls).filter((c) => String(c.body?.text).includes("new meeting request"))).toHaveLength(1);

    await w.t.finishAllScheduledFunctions(vi.runAllTimers);
    rows = await byChannel(w.t, requestId);
    expect(rows.whatsapp).toMatchObject({ status: "failed", attempts: 5 });
    expect(rows.whatsapp.lastError).toContain("131000");
    expect(waCalls(w.calls)).toHaveLength(5);
    expect(rows.telegram.status).toBe("sent");
    // Telegram reached the owner, so no admin help is needed.
    expect((await w.t.run((ctx) => ctx.db.get(requestId)))!.needsAdminAssist).toBe(false);
  });

  test("a Telegram failure does not stop WhatsApp; Telegram recovers on retry", async () => {
    vi.useFakeTimers();
    const w = await world();
    w.fail.telegram = { status: 502, description: "Bad Gateway" };
    const requestId = await createRequest(w);
    await runDue(w.t);
    let rows = await byChannel(w.t, requestId);
    expect(rows.whatsapp.status).toBe("sent");
    expect(rows.whatsapp.providerMessageId).toMatch(/^wamid\./);
    expect(rows.telegram).toMatchObject({ status: "retry_scheduled", attempts: 1 });

    w.fail.telegram = null;
    await w.t.finishAllScheduledFunctions(vi.runAllTimers);
    rows = await byChannel(w.t, requestId);
    expect(rows.telegram).toMatchObject({ status: "sent", attempts: 2 });
    // The first (undelivered) Telegram link was revoked when the retry minted a new one.
    const tokens = await w.t.run((ctx) => ctx.db.query("meetingResponseTokens").collect());
    expect(tokens.filter((t) => t.channel === "telegram").map((t) => !!t.revokedAt)).toEqual([true, false]);
  });

  test("permanent errors are not retried; when every channel fails the request is flagged for an admin", async () => {
    vi.useFakeTimers();
    const w = await world();
    w.fail.whatsapp = { status: 404, code: 132001 }; // template does not exist
    w.fail.telegram = { status: 403, description: "Forbidden: bot was blocked by the user" };
    const requestId = await createRequest(w);
    await w.t.finishAllScheduledFunctions(vi.runAllTimers);
    const rows = await byChannel(w.t, requestId);
    expect(rows.whatsapp).toMatchObject({ status: "failed", attempts: 1 });
    expect(rows.telegram).toMatchObject({ status: "failed", attempts: 1 });
    expect((await w.t.run((ctx) => ctx.db.get(requestId)))!.needsAdminAssist).toBe(true);
    const channels = await w.t.run((ctx) => ctx.db.query("meetingOwnerChannels").collect());
    expect(channels[0].telegramBlockedAt).toBeDefined();
    // Every link minted for a failed delivery was revoked.
    const tokens = await w.t.run((ctx) => ctx.db.query("meetingResponseTokens").collect());
    expect(tokens.every((t) => !!t.revokedAt)).toBe(true);
  });

  test("owners without a verified channel are flagged for admin-assisted notification", async () => {
    vi.useFakeTimers();
    const w = await world({ whatsapp: false, telegram: false });
    const requestId = await createRequest(w);
    const rows = await byChannel(w.t, requestId);
    expect(rows.whatsapp).toMatchObject({ status: "skipped", lastError: "not_set_up" });
    expect(rows.telegram).toMatchObject({ status: "skipped", lastError: "not_linked" });
    expect((await w.t.run((ctx) => ctx.db.get(requestId)))!.needsAdminAssist).toBe(true);
    expect(await w.admin.as.query(api.meetingAdmin.counts, {})).toEqual({ needsAssist: 1 });
    const missing = await w.admin.as.query(api.meetingAdmin.missingSetup, {});
    expect(missing.map((m) => m.profileId)).toEqual([w.profileId]);
  });

  test("WhatsApp without a recorded opt-in is never used", async () => {
    vi.useFakeTimers();
    const w = await world({ whatsapp: false, telegram: true });
    await w.admin.as.mutation(api.meetingAdmin.setOwnerWhatsApp, { profileId: w.profileId, number: OWNER_WA });
    const requestId = await createRequest(w);
    await runDue(w.t);
    const rows = await byChannel(w.t, requestId);
    expect(rows.whatsapp).toMatchObject({ status: "skipped", lastError: "no_opt_in" });
    expect(waCalls(w.calls)).toHaveLength(0);
  });
});

describe("owner notifications: content and links", () => {
  test("WhatsApp sends the approved template with the private link token as the URL button suffix; the token is never stored", async () => {
    vi.useFakeTimers();
    const w = await world({ telegram: false });
    const requestId = await createRequest(w);
    await runDue(w.t);
    const [call] = waCalls(w.calls);
    expect(call.url).toBe("https://graph.facebook.com/v27.0/1234567890/messages");
    const template = call.body!.template as { name: string; language: { code: string }; components: { type: string; sub_type: string; parameters: { text: string }[] }[] };
    expect(call.body).toMatchObject({ messaging_product: "whatsapp", to: OWNER_WA, type: "template" });
    expect(template).toMatchObject({ name: "meeting_request", language: { code: "en" } });
    const token = template.components[0].parameters[0].text;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(call.raw).not.toMatch(/Dawit|member@test/); // nothing about the subscriber

    // The link works for this request…
    expect((await w.t.mutation(api.meetingOwner.open, { token })).state).toBe("ok");
    // …and only its hash exists in the database or in scheduled-function arguments.
    const dump = await w.t.run(async (ctx) => {
      const rows: unknown[] = [];
      for (const table of ["meetingRequests", "meetingResponseTokens", "meetingNotifications", "meetingAuditLogs", "auditLogs", "rateLimits"] as const) rows.push(...(await ctx.db.query(table).collect()));
      rows.push(...(await ctx.db.system.query("_scheduled_functions").collect()));
      return JSON.stringify(rows);
    });
    expect(dump).not.toContain(token);
    expect((await notes(w.t, requestId))[0].destinationReference).toBe("+2519•••22");
  });

  test("Telegram owner messages carry a private link button, no subscriber details, and protected content", async () => {
    vi.useFakeTimers();
    const w = await world({ whatsapp: false });
    await createRequest(w);
    await runDue(w.t);
    const msg = ownerTg(w.calls).find((c) => String(c.body?.text).includes("new meeting request"))!;
    expect(msg.body).toMatchObject({ protect_content: true, link_preview_options: { is_disabled: true } });
    const url = JSON.stringify(msg.body!.reply_markup).match(/https:\/\/meethabesha\.test\/meeting\/respond\/([A-Za-z0-9_-]{43})/);
    expect(url).not.toBeNull();
    expect(msg.raw).not.toMatch(/Dawit|member@test/);
    expect((await w.t.mutation(api.meetingOwner.open, { token: url![1] })).state).toBe("ok");
  });

  test("owners get an update when the subscriber cancels after being reached", async () => {
    vi.useFakeTimers();
    const w = await world({ whatsapp: false });
    const requestId = await createRequest(w);
    await runDue(w.t);
    await w.member.as.mutation(api.meetings.cancel, { requestId });
    await runDue(w.t);
    expect(ownerTg(w.calls).some((c) => String(c.body?.text).includes("cancelled by the member"))).toBe(true);
    const update = (await notes(w.t, requestId)).find((n) => n.kind === "update")!;
    expect(update).toMatchObject({ event: "cancelled", status: "sent" });
  });
});

describe("owner Telegram setup", () => {
  test("/start mo_<token> links the owner's chat to the profile without member menus; tokens are single-use", async () => {
    const w = await world({ whatsapp: false, telegram: false });
    const { deepLink } = await w.admin.as.mutation(api.meetingAdmin.createOwnerTelegramLink, { profileId: w.profileId });
    expect(deepLink).toMatch(/^https:\/\/t\.me\/meethabesha_test_bot\?start=mo_[A-Za-z0-9_-]{43}$/);
    const before = telegramCalls(w.calls, "sendMessage").length;
    await w.t.action(internal.telegram.bot.processUpdate, { update: tgMessage(updateId++, OWNER_TG, `/start ${deepLink.split("?start=")[1]}`) });
    const replies = telegramCalls(w.calls, "sendMessage").slice(before);
    expect(replies).toHaveLength(1); // no welcome menu, no membership plans
    expect(String(replies[0].body?.text)).toContain("set up to receive");
    const ch = (await w.t.run((ctx) => ctx.db.query("meetingOwnerChannels").collect()))[0];
    expect(ch).toMatchObject({ profileId: w.profileId, telegramChatId: String(OWNER_TG.id) });

    // Reusing the link (or someone else using it) does nothing.
    await w.t.action(internal.telegram.bot.processUpdate, { update: tgMessage(updateId++, { id: 9002, first_name: "Other" }, `/start ${deepLink.split("?start=")[1]}`) });
    expect(String(lastMessage(w.calls).body?.text)).toContain("invalid or has expired");
    expect((await w.t.run((ctx) => ctx.db.query("meetingOwnerChannels").collect()))[0].telegramChatId).toBe(String(OWNER_TG.id));

    // /stopmeetings withdraws consent: later requests skip Telegram.
    await w.t.action(internal.telegram.bot.processUpdate, { update: tgMessage(updateId++, OWNER_TG, "/stopmeetings") });
    expect(String(lastMessage(w.calls).body?.text)).toContain("no longer receive meeting requests");
    const requestId = await createRequest(w);
    expect((await byChannel(w.t, requestId)).telegram).toMatchObject({ status: "skipped", lastError: "opted_out" });
  });

  test("blocking the bot marks the owner's Telegram channel blocked", async () => {
    const w = await world({ whatsapp: false });
    await w.t.action(internal.telegram.bot.processUpdate, {
      update: { update_id: updateId++, my_chat_member: { chat: { id: OWNER_TG.id, type: "private" }, from: { ...OWNER_TG, is_bot: false }, new_chat_member: { status: "kicked" } } },
    });
    const ch = (await w.t.run((ctx) => ctx.db.query("meetingOwnerChannels").collect()))[0];
    expect(ch.telegramBlockedAt).toBeDefined();
  });
});

describe("WhatsApp webhook", () => {
  const post = async (t: T, payload: unknown, sign = true) => {
    const raw = new TextEncoder().encode(JSON.stringify(payload));
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (sign) headers["X-Hub-Signature-256"] = await signWhatsAppPayload(raw, TEST_WA_APP_SECRET);
    return await t.fetch("/whatsapp/webhook", { method: "POST", headers, body: raw });
  };
  const statusPayload = (id: string, status: string) => ({
    object: "whatsapp_business_account",
    entry: [{ id: "WABA", changes: [{ field: "messages", value: { messaging_product: "whatsapp", statuses: [{ id, status, timestamp: "1", recipient_id: "251911000222" }] } }] }],
  });

  test("verification handshake needs the verify token", async () => {
    const w = await world({ whatsapp: false, telegram: false });
    const ok = await w.t.fetch(`/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${TEST_WA_VERIFY_TOKEN}&hub.challenge=1158201444`, { method: "GET" });
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("1158201444");
    const bad = await w.t.fetch("/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1", { method: "GET" });
    expect(bad.status).toBe(403);
  });

  test("signed delivery receipts mark notifications delivered; unsigned or forged requests are rejected", async () => {
    vi.useFakeTimers();
    const w = await world({ telegram: false });
    const requestId = await createRequest(w);
    await runDue(w.t);
    const wa = (await byChannel(w.t, requestId)).whatsapp;
    expect(wa.status).toBe("sent");

    expect((await post(w.t, statusPayload(wa.providerMessageId!, "delivered"), false)).status).toBe(401);
    const forged = await w.t.fetch("/whatsapp/webhook", { method: "POST", headers: { "X-Hub-Signature-256": `sha256=${"0".repeat(64)}` }, body: JSON.stringify(statusPayload(wa.providerMessageId!, "delivered")) });
    expect(forged.status).toBe(401);
    expect((await byChannel(w.t, requestId)).whatsapp.status).toBe("sent");

    expect((await post(w.t, statusPayload(wa.providerMessageId!, "delivered"))).status).toBe(200);
    expect((await byChannel(w.t, requestId)).whatsapp).toMatchObject({ status: "delivered" });
    // A late "sent" or a retried webhook never moves it backwards.
    await post(w.t, statusPayload(wa.providerMessageId!, "sent"));
    await post(w.t, statusPayload(wa.providerMessageId!, "failed"));
    expect((await byChannel(w.t, requestId)).whatsapp.status).toBe("delivered");
  });

  test("a STOP reply opts the owner out of WhatsApp", async () => {
    const w = await world({ telegram: false });
    const res = await post(w.t, {
      object: "whatsapp_business_account",
      entry: [{ changes: [{ field: "messages", value: { messages: [{ from: "251911000222", id: "wamid.in", type: "text", text: { body: "STOP" } }] } }] }],
    });
    expect(res.status).toBe(200);
    const ch = (await w.t.run((ctx) => ctx.db.query("meetingOwnerChannels").collect()))[0];
    expect(ch.whatsappOptOutAt).toBeDefined();
  });

  test("the webhook fails closed without its secrets", async () => {
    const w = await world({ whatsapp: false, telegram: false });
    delete process.env.WHATSAPP_APP_SECRET;
    expect((await post(w.t, statusPayload("wamid.x", "delivered"))).status).toBe(503);
  });
});

describe("subscriber notices", () => {
  test("the subscriber hears about the owner's answer on linked Telegram and by email, with no owner details", async () => {
    vi.useFakeTimers();
    const w = await world({ telegram: false });
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM = "Meethabesha <hello@test.local>";
    await markAdult(w.t, w.member.id);
    await linkTelegram(w.t, w.member.as, { id: 7777, first_name: "Dawit" });
    const requestId = await createRequest(w);
    await runDue(w.t);
    const token = ((waCalls(w.calls)[0].body!.template as { components: { parameters: { text: string }[] }[] }).components[0].parameters[0].text);
    await w.t.mutation(api.meetingOwner.respond, { token, action: "decline" });
    await w.t.finishAllScheduledFunctions(vi.runAllTimers);

    const tg = telegramCalls(w.calls, "sendMessage").filter((c) => String(c.body?.chat_id) === "7777");
    expect(tg.some((c) => String(c.body?.text).includes("was declined"))).toBe(true);
    const email = w.calls.filter((c) => c.url.includes("resend.com") && String(c.body?.subject).includes("meeting"));
    expect(email).toHaveLength(1);
    expect(email[0].raw).not.toMatch(/Selam|251911|wamid/);
    expect(email[0].raw).toContain(`/dashboard/meetings/${requestId}`);
    expect(await w.member.as.query(api.meetings.unreadCount, {})).toBe(1);
  });
});
