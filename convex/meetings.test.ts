import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  createUser,
  enableMeetings,
  errorCode,
  expireSubscriptions,
  insertProfile,
  OPEN_WEEK,
  seedPlans,
  setup,
  subscribe,
  type As,
  type T,
} from "./testHelpers.test-utils";

const DAY = 24 * 60 * 60 * 1000;

async function world() {
  const t = setup();
  enableMeetings();
  const plans = await seedPlans(t);
  const admin = await createUser(t, { email: "admin@test.local", role: "admin", name: "Admin Abebe" });
  const profileId = await insertProfile(t, admin.id, { name: "Selam", category: "VIP", phone: "+251922333444" });
  await admin.as.mutation(api.meetingAdmin.saveAvailability, { profileId, ...OPEN_WEEK });
  const member = await createUser(t, { email: "member@test.local", name: "Dawit Bekele" });
  await subscribe(t, member.as, plans.vip);
  return { t, plans, admin, member, profileId };
}

async function slots(as: As, profileId: Id<"profiles">) {
  const info = await as.query(api.meetings.bookingInfo, { profileId });
  if (!info.ok) throw new Error(`bookingInfo: ${info.code}`);
  return info.slots;
}

async function request(as: As, profileId: Id<"profiles">, slotIndex = 0, extra: { message?: string; venueNote?: string } = {}) {
  const s = await slots(as, profileId);
  return await as.mutation(api.meetings.create, { profileId, startAt: s[slotIndex], meetingType: "public_place", ...extra });
}

const credits = (t: T, userId: Id<"users">) =>
  t.run(async (ctx) => (await ctx.db.query("contactCredits").withIndex("by_user", (q) => q.eq("userId", userId)).collect()).map((c) => c.remainingCredits));

afterEach(() => {
  vi.useRealTimers();
});

describe("meeting requests: who may request", () => {
  test("an eligible subscriber requests a meeting; it starts pending and uses no contact credit", async () => {
    const { t, member, profileId } = await world();
    const before = await credits(t, member.id);
    const s = await slots(member.as, profileId);
    expect(s.length).toBeGreaterThan(10);
    expect(s.every((x) => x > Date.now() + DAY - 1000)).toBe(true); // 24 hours' notice

    const { requestId } = await member.as.mutation(api.meetings.create, { profileId, startAt: s[0], meetingType: "video", message: "Hello! I'd love to meet for coffee.", venueNote: "Tomoca, Piassa" });
    const r = (await t.run((ctx) => ctx.db.get(requestId)))!;
    expect(r.status).toBe("pending_owner_response");
    expect(r.requestedEndAt - r.requestedStartAt).toBe(60 * 60 * 1000);
    expect(r.timezone).toBe("Africa/Addis_Ababa");
    expect(r.deadlineAt).toBeLessThanOrEqual(r.requestedStartAt - 60 * 60 * 1000);

    expect(await credits(t, member.id)).toEqual(before);
    expect(await t.run((ctx) => ctx.db.query("contactUnlocks").collect())).toHaveLength(0);
    const history = await t.run((ctx) => ctx.db.query("meetingAuditLogs").collect());
    // This owner has no verified channel yet, so the request is flagged for an admin to pass on.
    expect(history.map((h) => [h.action, h.toStatus ?? null])).toEqual([
      ["created", "pending_owner_response"],
      ["admin_assist_needed", null],
    ]);
    expect(r.needsAdminAssist).toBe(true);

    const status = await member.as.query(api.meetings.eligibility, { profileId });
    expect(status).toMatchObject({ signedIn: true, eligible: true, activeRequestId: requestId, activeStatus: "pending_owner_response" });
  });

  test("unauthenticated visitors cannot request", async () => {
    const { t, profileId, member } = await world();
    const s = await slots(member.as, profileId);
    expect(await errorCode(t.mutation(api.meetings.create, { profileId, startAt: s[0], meetingType: "video" }))).toBe("UNAUTHENTICATED");
    expect(await t.query(api.meetings.eligibility, { profileId })).toEqual({ signedIn: false });
    expect(await t.query(api.meetings.bookingInfo, { profileId })).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });
  });

  test("an expired subscription cannot request", async () => {
    const { t, member, profileId } = await world();
    const s = await slots(member.as, profileId);
    await expireSubscriptions(t, member.id);
    expect(await errorCode(member.as.mutation(api.meetings.create, { profileId, startAt: s[0], meetingType: "video" }))).toBe("NO_SUBSCRIPTION");
    expect(await member.as.query(api.meetings.bookingInfo, { profileId })).toMatchObject({ ok: false, code: "NO_SUBSCRIPTION" });
    const free = await createUser(t, { email: "free@test.local" });
    expect(await errorCode(free.as.mutation(api.meetings.create, { profileId, startAt: s[0], meetingType: "video" }))).toBe("NO_SUBSCRIPTION");
  });

  test("category access is enforced and cumulative", async () => {
    const { t, plans, admin, member } = await world();
    const vvipProfile = await insertProfile(t, admin.id, { name: "Hana", category: "VVIP" });
    await admin.as.mutation(api.meetingAdmin.saveAvailability, { profileId: vvipProfile, ...OPEN_WEEK });
    const vvipMember = await createUser(t, { email: "vvip@test.local" });
    await subscribe(t, vvipMember.as, plans.vvip);
    const s = await slots(vvipMember.as, vvipProfile);
    expect(await errorCode(member.as.mutation(api.meetings.create, { profileId: vvipProfile, startAt: s[0], meetingType: "video" }))).toBe("TIER_REQUIRED");
    expect(await member.as.query(api.meetings.eligibility, { profileId: vvipProfile })).toMatchObject({ eligible: false, reason: "TIER_REQUIRED", requiredTier: "VVIP" });
    // A VVIP membership covers VIP and VVIP profiles.
    await vvipMember.as.mutation(api.meetings.create, { profileId: vvipProfile, startAt: s[0], meetingType: "video" });
  });

  test("inactive profiles, disabled meetings and missing configuration are rejected", async () => {
    const { t, admin, member, profileId } = await world();
    const s = await slots(member.as, profileId);
    for (const status of ["draft", "hidden", "archived"] as const) {
      const pid = await insertProfile(t, admin.id, { status });
      await admin.as.mutation(api.meetingAdmin.saveAvailability, { profileId: pid, ...OPEN_WEEK });
      expect(await errorCode(member.as.mutation(api.meetings.create, { profileId: pid, startAt: s[0], meetingType: "video" }))).toBe("NOT_AVAILABLE");
    }
    expect(await errorCode(member.as.mutation(api.meetings.create, { profileId: "not-an-id", startAt: s[0], meetingType: "video" }))).toBe("NOT_AVAILABLE");

    await admin.as.mutation(api.meetingAdmin.saveAvailability, { profileId, ...OPEN_WEEK, enabled: false });
    expect(await errorCode(member.as.mutation(api.meetings.create, { profileId, startAt: s[0], meetingType: "video" }))).toBe("MEETINGS_DISABLED");
    await admin.as.mutation(api.meetingAdmin.saveAvailability, { profileId, ...OPEN_WEEK });

    delete process.env.MEETING_RESPONSE_TOKEN_SECRET;
    expect(await errorCode(member.as.mutation(api.meetings.create, { profileId, startAt: s[0], meetingType: "video" }))).toBe("MEETINGS_NOT_CONFIGURED");
    enableMeetings();
  });
});

describe("meeting requests: availability is decided on the server", () => {
  test("past, unaligned, blocked and unoffered times are rejected", async () => {
    const { admin, member, profileId } = await world();
    const s = await slots(member.as, profileId);
    const create = (startAt: number, meetingType: "video" | "public_place" | "other" = "video") =>
      errorCode(member.as.mutation(api.meetings.create, { profileId, startAt, meetingType }));
    expect(await create(s[0] - 7 * DAY)).toBe("SLOT_UNAVAILABLE"); // past
    expect(await create(Date.now() + 60 * 60 * 1000)).toBe("SLOT_UNAVAILABLE"); // inside the notice period
    expect(await create(s[0] + 15 * 60 * 1000)).toBe("SLOT_UNAVAILABLE"); // not a slot start
    expect(await create(Date.now() + 60 * DAY)).toBe("SLOT_UNAVAILABLE"); // beyond the booking window

    const blockedDay = new Date(s[0] + 3 * 60 * 60 * 1000).toISOString().slice(0, 10); // local date of the first slot (UTC+3)
    await admin.as.mutation(api.meetingAdmin.saveAvailability, { profileId, ...OPEN_WEEK, blockedDates: [blockedDay] });
    expect(await create(s[0])).toBe("SLOT_UNAVAILABLE");
    await admin.as.mutation(api.meetingAdmin.saveAvailability, { profileId, ...OPEN_WEEK, allowedTypes: ["video"] });
    expect(await create(s[0], "other")).toBe("TYPE_NOT_ALLOWED");
  });

  test("contact details in free text are refused", async () => {
    const { member, profileId } = await world();
    for (const message of ["Call me on 0911 223 344", "my email is dawit@example.com", "find me @dawit_b", "t.me/dawit"]) {
      expect(await errorCode(request(member.as, profileId, 0, { message }))).toBe("CONTACT_DETAILS_NOT_ALLOWED");
    }
    expect(await errorCode(request(member.as, profileId, 0, { venueNote: "+251911223344" }))).toBe("CONTACT_DETAILS_NOT_ALLOWED");
    expect(await errorCode(request(member.as, profileId, 0, { message: "x".repeat(501) }))).toBe("TEXT_TOO_LONG");
  });

  test("one active request per profile, at most three waiting, and no overlapping requests", async () => {
    const { t, admin, member, profileId } = await world();
    await request(member.as, profileId, 0);
    expect(await errorCode(request(member.as, profileId, 5))).toBe("MEETING_EXISTS");
    const others = [];
    for (let i = 0; i < 3; i++) {
      const pid = await insertProfile(t, admin.id, { name: `P${i}` });
      await admin.as.mutation(api.meetingAdmin.saveAvailability, { profileId: pid, ...OPEN_WEEK });
      others.push(pid);
    }
    expect(await errorCode(request(member.as, others[0], 0))).toBe("SUBSCRIBER_CONFLICT"); // same time as the first request
    await request(member.as, others[0], 3);
    await request(member.as, others[1], 6);
    expect(await errorCode(request(member.as, others[2], 9))).toBe("TOO_MANY_PENDING");
  });

  test("the booking view hides held times without saying they are booked", async () => {
    const { t, member, profileId } = await world();
    const s = await slots(member.as, profileId);
    const { requestId } = await member.as.mutation(api.meetings.create, { profileId, startAt: s[0], meetingType: "video" });
    // Pending requests don't hold the calendar; a confirmed meeting does (with its buffer).
    expect(await slots(member.as, profileId)).toContain(s[0]);
    await t.run((ctx) => ctx.db.patch(requestId, { status: "confirmed", heldStartAt: s[0], heldEndAt: s[0] + 3600_000, confirmedStartAt: s[0], confirmedEndAt: s[0] + 3600_000 }));
    const after = await slots(member.as, profileId);
    expect(after).not.toContain(s[0]);
    // The next slot starts 90 minutes later: exactly the 60-minute meeting plus its 30-minute buffer, so it stays open.
    expect(after).toContain(s[1]);
  });
});

describe("meeting requests: privacy and lifecycle", () => {
  test("meeting payloads never include private contacts, even after a contact unlock", async () => {
    const { member, profileId } = await world();
    const { requestId } = await request(member.as, profileId, 0, { message: "Hi Selam" });
    await member.as.mutation(api.unlocks.unlock, { profileId });
    const payloads = JSON.stringify([
      await member.as.query(api.meetings.get, { requestId }),
      await member.as.query(api.meetings.mine, {}),
      await member.as.query(api.meetings.bookingInfo, { profileId }),
    ]);
    expect(payloads).not.toContain("922333444");
    expect(payloads).not.toContain("911000111");
    expect(payloads).not.toMatch(/whatsapp|phone/i);
  });

  test("only the requester can see or cancel a request", async () => {
    const { t, member, profileId } = await world();
    const { requestId } = await request(member.as, profileId);
    const other = await createUser(t, { email: "other@test.local" });
    expect(await other.as.query(api.meetings.get, { requestId })).toBeNull();
    expect(await errorCode(other.as.mutation(api.meetings.cancel, { requestId }))).toBe("NOT_FOUND");
    expect(await errorCode(other.as.mutation(api.meetings.respondToProposal, { requestId, accept: true }))).toBe("NOT_FOUND");
  });

  test("cancel, then no further changes; invalid transitions are rejected", async () => {
    const { t, member, profileId } = await world();
    const { requestId } = await request(member.as, profileId);
    expect(await errorCode(member.as.mutation(api.meetings.respondToProposal, { requestId, accept: true }))).toBe("INVALID_TRANSITION");
    await member.as.mutation(api.meetings.cancel, { requestId });
    const r = (await t.run((ctx) => ctx.db.get(requestId)))!;
    expect(r.status).toBe("cancelled_by_subscriber");
    expect(r.closedAt).toBeDefined();
    expect(await errorCode(member.as.mutation(api.meetings.cancel, { requestId }))).toBe("INVALID_TRANSITION");
    expect((await member.as.query(api.meetings.get, { requestId }))!.canCancel).toBe(false);
  });

  test("the sweep expires unanswered requests and completes past meetings", async () => {
    const { t, member, profileId } = await world();
    const { requestId } = await request(member.as, profileId, 0);
    await t.run((ctx) => ctx.db.patch(requestId, { deadlineAt: Date.now() - 1000 }));
    await t.mutation(internal.meetings.sweep, {});
    const expired = (await t.run((ctx) => ctx.db.get(requestId)))!;
    expect(expired).toMatchObject({ status: "expired", closedReason: "no_owner_response", subscriberUnread: true });
    expect(await member.as.query(api.meetings.unreadCount, {})).toBe(1);
    await member.as.mutation(api.meetings.markSeen, { requestId });
    expect(await member.as.query(api.meetings.unreadCount, {})).toBe(0);

    const { requestId: next } = await request(member.as, profileId, 2);
    await t.run((ctx) => ctx.db.patch(next, { status: "confirmed", confirmedStartAt: 1, confirmedEndAt: 2, heldStartAt: 1, heldEndAt: 2, deadlineAt: Date.now() - 1 }));
    await t.mutation(internal.meetings.sweep, {});
    expect((await t.run((ctx) => ctx.db.get(next)))!.status).toBe("completed");
  });
});
