import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  createUser,
  enableMeetings,
  errorCode,
  insertProfile,
  OPEN_WEEK,
  seedPlans,
  setup,
  subscribe,
  tokenFromUrl,
  type As,
  type T,
} from "./testHelpers.test-utils";

async function world() {
  const t = setup();
  enableMeetings();
  const plans = await seedPlans(t);
  const admin = await createUser(t, { email: "admin@test.local", role: "admin", name: "Admin Abebe" });
  const profileId = await insertProfile(t, admin.id, { name: "Selam", category: "VIP" });
  await admin.as.mutation(api.meetingAdmin.saveAvailability, { profileId, ...OPEN_WEEK });
  const member = await createUser(t, { email: "member@test.local", name: "Dawit" });
  await subscribe(t, member.as, plans.vip);
  return { t, plans, admin, member, profileId };
}

async function createRequest(member: As, profileId: Id<"profiles">, slot = 0) {
  const info = await member.query(api.meetings.bookingInfo, { profileId });
  if (!info.ok) throw new Error(info.code);
  return (await member.mutation(api.meetings.create, { profileId, startAt: info.slots[slot], meetingType: "video" })).requestId;
}

const getReq = (t: T, id: Id<"meetingRequests">) => t.run(async (ctx) => (await ctx.db.get(id))!);

afterEach(() => {
  vi.useRealTimers();
});

describe("meeting admin: authorization", () => {
  test("every admin function rejects customers, subscribers, moderators and visitors", async () => {
    const { t, member, profileId } = await world();
    const requestId = await createRequest(member.as, profileId);
    const notificationId = (await t.run((ctx) => ctx.db.query("meetingNotifications").first()))!._id;
    const customer = await createUser(t, { email: "c@test.local" });
    const moderator = await createUser(t, { email: "mod@test.local", role: "moderator" });

    const calls = (as: As | T) => [
      as.query(api.meetingAdmin.list, {}),
      as.query(api.meetingAdmin.get, { requestId }),
      as.query(api.meetingAdmin.counts, {}),
      as.query(api.meetingAdmin.profileSetup, { profileId }),
      as.query(api.meetingAdmin.configStatus, {}),
      as.query(api.meetingAdmin.missingSetup, {}),
      as.mutation(api.meetingAdmin.saveAvailability, { profileId, ...OPEN_WEEK }),
      as.mutation(api.meetingAdmin.cancel, { requestId, reason: "Safety" }),
      as.mutation(api.meetingAdmin.revokeLinks, { requestId, reason: "Safety" }),
      as.mutation(api.meetingAdmin.resendInvitations, { requestId }),
      as.mutation(api.meetingAdmin.manualLink, { requestId }),
      as.mutation(api.meetingAdmin.retryNotification, { notificationId }),
      as.mutation(api.meetingAdmin.markOutcome, { requestId, outcome: "no_show" }),
      as.mutation(api.meetingAdmin.setOwnerWhatsApp, { profileId, number: "+251911000222" }),
      as.mutation(api.meetingAdmin.recordWhatsAppOptIn, { profileId, source: "Agreed in person on 2026-11-01" }),
      as.mutation(api.meetingAdmin.recordWhatsAppOptOut, { profileId }),
      as.mutation(api.meetingAdmin.setOwnerLocale, { profileId, locale: "am" }),
      as.mutation(api.meetingAdmin.createOwnerTelegramLink, { profileId }),
      as.mutation(api.meetingAdmin.unlinkOwnerTelegram, { profileId }),
    ];
    for (const who of [customer.as, member.as, moderator.as]) {
      const codes = await Promise.all(calls(who).map((p) => errorCode(p)));
      expect(new Set(codes)).toEqual(new Set(["FORBIDDEN"]));
    }
    const anon = await Promise.all(calls(t).map((p) => errorCode(p)));
    expect(new Set(anon)).toEqual(new Set(["UNAUTHENTICATED"]));
    expect((await getReq(t, requestId)).status).toBe("pending_owner_response");
  });
});

describe("meeting admin: moderation", () => {
  test("admins see requests with notification status and history, and can cancel for safety", async () => {
    const { t, admin, member, profileId } = await world();
    const requestId = await createRequest(member.as, profileId);
    const { url } = await admin.as.mutation(api.meetingAdmin.manualLink, { requestId });

    const rows = await admin.as.query(api.meetingAdmin.list, { needsAssist: false });
    expect(rows.map((r) => r._id)).toEqual([requestId]);
    expect(rows[0]).toMatchObject({ subscriber: { email: "member@test.local" }, profile: { name: "Selam" }, notifications: { whatsapp: { status: "skipped" }, telegram: { status: "skipped" } } });
    expect(await admin.as.query(api.meetingAdmin.list, { status: "confirmed" })).toEqual([]);
    expect(await admin.as.query(api.meetingAdmin.list, { subscriberEmail: "member@test.local" })).toHaveLength(1);
    expect(await admin.as.query(api.meetingAdmin.list, { profileId })).toHaveLength(1);

    await admin.as.mutation(api.meetingAdmin.cancel, { requestId, reason: "Safety report received" });
    expect(await getReq(t, requestId)).toMatchObject({ status: "cancelled_by_admin", closedReason: "admin_cancelled", subscriberUnread: true });
    expect(await t.mutation(api.meetingOwner.open, { token: tokenFromUrl(url) })).toEqual({ state: "revoked" });
    const detail = (await admin.as.query(api.meetingAdmin.get, { requestId }))!;
    expect(detail.history.map((h) => h.action)).toContain("cancelled_by_admin");
    expect(detail.history.find((h) => h.action === "cancelled_by_admin")).toMatchObject({ actorType: "admin", actorName: "Admin Abebe", metadata: { reason: "Safety report received" } });
    expect(detail.links).toMatchObject({ active: 0, revoked: 1 });
    // The member sees that it was cancelled, but not the admin's reason or name.
    const mine = JSON.stringify(await member.as.query(api.meetings.get, { requestId }));
    expect(mine).not.toContain("Safety report");
    expect(mine).not.toContain("Admin Abebe");
    expect(await errorCode(admin.as.mutation(api.meetingAdmin.cancel, { requestId, reason: "again" }))).toBe("INVALID_TRANSITION");
    const audit = await t.run((ctx) => ctx.db.query("auditLogs").withIndex("by_target", (q) => q.eq("targetType", "meeting").eq("targetId", requestId)).collect());
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["meeting.manual_link_created", "meeting.cancelled"]));
  });

  test("resending invitations revokes the old links; outcomes need a started meeting", async () => {
    const { t, admin, member, profileId } = await world();
    const requestId = await createRequest(member.as, profileId);
    const old = tokenFromUrl((await admin.as.mutation(api.meetingAdmin.manualLink, { requestId })).url);
    await admin.as.mutation(api.meetingAdmin.resendInvitations, { requestId });
    expect(await t.mutation(api.meetingOwner.open, { token: old })).toEqual({ state: "revoked" });
    const fresh = tokenFromUrl((await admin.as.mutation(api.meetingAdmin.manualLink, { requestId })).url);
    await t.mutation(api.meetingOwner.respond, { token: fresh, action: "accept" });
    expect(await errorCode(admin.as.mutation(api.meetingAdmin.markOutcome, { requestId, outcome: "no_show" }))).toBe("INVALID_TRANSITION");
    await t.run((ctx) => ctx.db.patch(requestId, { confirmedStartAt: Date.now() - 1000 }));
    await admin.as.mutation(api.meetingAdmin.markOutcome, { requestId, outcome: "no_show" });
    expect((await getReq(t, requestId)).status).toBe("no_show");
    expect(await errorCode(admin.as.mutation(api.meetingAdmin.resendInvitations, { requestId }))).toBe("INVALID_STATE");
  });
});

describe("meeting admin: setup", () => {
  test("availability is validated on the server", async () => {
    const { admin, profileId } = await world();
    const save = (patch: Partial<typeof OPEN_WEEK>) => errorCode(admin.as.mutation(api.meetingAdmin.saveAvailability, { profileId, ...OPEN_WEEK, ...patch }));
    expect(await save({ timezone: "Mars/Olympus" })).toBe("INVALID_AVAILABILITY");
    expect(await save({ weeklyAvailability: [{ weekday: 1, startMin: 600, endMin: 720 }, { weekday: 1, startMin: 690, endMin: 810 }] })).toBe("INVALID_AVAILABILITY");
    expect(await save({ weeklyAvailability: [] })).toBe("INVALID_AVAILABILITY"); // enabled with no windows
    expect(await save({ weeklyAvailability: [], enabled: false })).toBeNull();
    expect(await save({ timezone: "America/New_York" })).toBeNull();
    const setupView = await admin.as.query(api.meetingAdmin.profileSetup, { profileId });
    expect(setupView.availability).toMatchObject({ enabled: true, timezone: "America/New_York" });
  });

  test("owner WhatsApp numbers: international format, a new number needs a new opt-in, and contacts.write is required", async () => {
    const { t, admin, profileId } = await world();
    expect(await errorCode(admin.as.mutation(api.meetingAdmin.setOwnerWhatsApp, { profileId, number: "0911000222" }))).toBe("INVALID_NUMBER");
    expect(await errorCode(admin.as.mutation(api.meetingAdmin.recordWhatsAppOptIn, { profileId, source: "Agreed in person" }))).toBe("INVALID_STATE");
    await admin.as.mutation(api.meetingAdmin.setOwnerWhatsApp, { profileId, number: "+251 911-000-222" });
    expect(await errorCode(admin.as.mutation(api.meetingAdmin.recordWhatsAppOptIn, { profileId, source: "ok" }))).toBe("SOURCE_REQUIRED");
    await admin.as.mutation(api.meetingAdmin.recordWhatsAppOptIn, { profileId, source: "Agreed in person on 2026-11-01" });
    let ch = (await t.run((ctx) => ctx.db.query("meetingOwnerChannels").collect()))[0];
    expect(ch).toMatchObject({ whatsappNumber: "+251911000222", whatsappOptInSource: "Agreed in person on 2026-11-01" });
    await admin.as.mutation(api.meetingAdmin.setOwnerWhatsApp, { profileId, number: "+251922000333" });
    ch = (await t.run((ctx) => ctx.db.query("meetingOwnerChannels").collect()))[0];
    expect(ch.whatsappOptInAt).toBeUndefined();
    const view = await admin.as.query(api.meetingAdmin.profileSetup, { profileId });
    expect(view.owner.whatsapp).toBe("+251922000333"); // admins have contacts.read
    expect(view.owner.whatsappState).toMatchObject({ deliverable: false, reason: "no_opt_in" });
  });
});

describe("meeting lifecycle hooks", () => {
  test("deleting a profile cancels its meetings and erases its meeting settings", async () => {
    const { t, admin, member, profileId } = await world();
    const requestId = await createRequest(member.as, profileId);
    await admin.as.mutation(api.adminProfiles.setPublication, { id: profileId, status: "archived" });
    await admin.as.mutation(api.adminProfiles.remove, { id: profileId, confirmName: "Selam" });
    expect(await getReq(t, requestId)).toMatchObject({ status: "cancelled_by_admin", closedReason: "profile_deleted" });
    expect(await t.run((ctx) => ctx.db.query("meetingAvailability").collect())).toHaveLength(0);
    expect((await member.as.query(api.meetings.get, { requestId }))!.profile.available).toBe(false);
  });

  test("closing an account cancels the member's meetings and clears their messages", async () => {
    const { t, member, profileId } = await world();
    const info = await member.as.query(api.meetings.bookingInfo, { profileId });
    if (!info.ok) throw new Error(info.code);
    const { requestId } = await member.as.mutation(api.meetings.create, { profileId, startAt: info.slots[0], meetingType: "video", message: "Hello there" });
    await member.as.mutation(api.users.closeMyAccount, { confirm: "CLOSE" });
    const r = await getReq(t, requestId);
    expect(r).toMatchObject({ status: "cancelled_by_subscriber", closedReason: "account_closed" });
    expect(r.optionalMessage).toBeUndefined();
  });
});
