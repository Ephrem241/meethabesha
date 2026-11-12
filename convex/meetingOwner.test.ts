import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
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
  tokenFromUrl,
  type As,
  type T,
} from "./testHelpers.test-utils";

const HOUR = 60 * 60 * 1000;

async function world() {
  const t = setup();
  enableMeetings();
  const plans = await seedPlans(t);
  const admin = await createUser(t, { email: "admin@test.local", role: "admin", name: "Admin Abebe" });
  const profileId = await insertProfile(t, admin.id, { name: "Selam", category: "VIP" });
  await admin.as.mutation(api.meetingAdmin.saveAvailability, { profileId, ...OPEN_WEEK });
  const member = await createUser(t, { email: "dawit@test.local", name: "Dawit Bekele" });
  await subscribe(t, member.as, plans.vip);
  return { t, plans, admin, member, profileId };
}

async function requestWithLink(t: T, admin: As, member: As, profileId: Id<"profiles">, slotIndex = 0) {
  const info = await member.query(api.meetings.bookingInfo, { profileId });
  if (!info.ok) throw new Error(info.code);
  const { requestId } = await member.mutation(api.meetings.create, { profileId, startAt: info.slots[slotIndex], meetingType: "public_place", message: "Coffee?", venueNote: "Tomoca, Piassa" });
  const { url } = await admin.mutation(api.meetingAdmin.manualLink, { requestId });
  return { requestId, token: tokenFromUrl(url), startAt: info.slots[slotIndex] };
}

const getReq = (t: T, id: Id<"meetingRequests">) => t.run(async (ctx) => (await ctx.db.get(id))!);

afterEach(() => {
  vi.useRealTimers();
});

describe("owner response links", () => {
  test("the owner sees the request (first name and joining month only) and accepts it", async () => {
    const { t, admin, member, profileId } = await world();
    const { requestId, token, startAt } = await requestWithLink(t, admin.as, member.as, profileId);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const opened = await t.mutation(api.meetingOwner.open, { token });
    expect(opened.state).toBe("ok");
    if (opened.state !== "ok") return;
    expect(opened.view).toMatchObject({ profileName: "Selam", requester: { firstName: "Dawit" }, message: "Coffee?", venueNote: "Tomoca, Piassa", canRespond: true, requestedStartAt: startAt });
    expect(opened.view.requester.memberSince).toMatch(/^\d{4}-\d{2}$/);
    const raw = JSON.stringify(opened);
    expect(raw).not.toContain("dawit@test.local");
    expect(raw).not.toContain("Bekele");
    expect(raw).not.toContain(member.id);

    const res = await t.mutation(api.meetingOwner.respond, { token, action: "accept", note: "Let's meet in the hotel lobby café." });
    expect(res).toEqual({ ok: true, status: "confirmed" });
    const r = await getReq(t, requestId);
    expect(r).toMatchObject({ status: "confirmed", confirmedStartAt: startAt, heldStartAt: startAt, subscriberUnread: true, ownerNote: "Let's meet in the hotel lobby café." });
    const history = await t.run((ctx) => ctx.db.query("meetingAuditLogs").withIndex("by_request", (q) => q.eq("requestId", requestId)).collect());
    expect(history.filter((h) => h.actorType !== "admin").map((h) => [h.action, h.fromStatus ?? null, h.toStatus ?? null])).toEqual([
      ["created", null, "pending_owner_response"],
      ["admin_assist_needed", null, null],
      ["accepted", "pending_owner_response", "accepted"],
      ["confirmed", "accepted", "confirmed"],
    ]);

    // Replay: the link is now view-only.
    expect(await t.mutation(api.meetingOwner.respond, { token, action: "decline" })).toEqual({ ok: false, state: "responded" });
    expect((await t.mutation(api.meetingOwner.open, { token })).state).toBe("responded");
  });

  test("the owner declines", async () => {
    const { t, admin, member, profileId } = await world();
    const { requestId, token } = await requestWithLink(t, admin.as, member.as, profileId);
    expect(await t.mutation(api.meetingOwner.respond, { token, action: "decline" })).toEqual({ ok: true, status: "declined" });
    expect(await getReq(t, requestId)).toMatchObject({ status: "declined", closedReason: "owner_declined", subscriberUnread: true });
    expect(await t.mutation(api.meetingOwner.open, { token })).toMatchObject({ state: "closed" });
    expect(await t.mutation(api.meetingOwner.respond, { token, action: "accept" })).toEqual({ ok: false, state: "closed" });
  });

  test("the owner proposes another time; the subscriber confirms it", async () => {
    const { t, admin, member, profileId } = await world();
    const { requestId, token, startAt } = await requestWithLink(t, admin.as, member.as, profileId);
    const proposed = startAt + 26 * HOUR + 15 * 60 * 1000;

    expect(await t.mutation(api.meetingOwner.respond, { token, action: "propose", startAt: Date.now() - HOUR })).toMatchObject({ ok: false, state: "invalid_input", code: "INVALID_TIME" });
    expect(await t.mutation(api.meetingOwner.respond, { token, action: "propose", startAt: proposed + 7 * 60 * 1000 })).toMatchObject({ ok: false, code: "INVALID_TIME" });
    expect(await t.mutation(api.meetingOwner.respond, { token, action: "propose", startAt: proposed, note: "WhatsApp me on 0911223344" })).toMatchObject({ ok: false, code: "CONTACT_DETAILS_NOT_ALLOWED" });

    expect(await t.mutation(api.meetingOwner.respond, { token, action: "propose", startAt: proposed, note: "Video works too." })).toEqual({ ok: true, status: "pending_subscriber_confirmation" });
    const r = await getReq(t, requestId);
    expect(r).toMatchObject({ status: "pending_subscriber_confirmation", proposedStartAt: proposed, proposedEndAt: proposed + HOUR, heldStartAt: proposed });
    expect(r.confirmedStartAt).toBeUndefined(); // not confirmed until the subscriber accepts

    const detail = (await member.as.query(api.meetings.get, { requestId }))!;
    expect(detail).toMatchObject({ canRespondToProposal: true, proposedStartAt: proposed, ownerNote: "Video works too." });
    expect(await member.as.mutation(api.meetings.respondToProposal, { requestId, accept: true })).toEqual({ status: "confirmed" });
    expect(await getReq(t, requestId)).toMatchObject({ status: "confirmed", confirmedStartAt: proposed, heldStartAt: proposed });
  });

  test("the subscriber rejects a proposal", async () => {
    const { t, admin, member, profileId } = await world();
    const { requestId, token, startAt } = await requestWithLink(t, admin.as, member.as, profileId);
    await t.mutation(api.meetingOwner.respond, { token, action: "propose", startAt: startAt + 24 * HOUR });
    await member.as.mutation(api.meetings.respondToProposal, { requestId, accept: false });
    const r = await getReq(t, requestId);
    expect(r).toMatchObject({ status: "cancelled_by_subscriber", closedReason: "alternative_rejected" });
    expect(r.heldStartAt).toBeUndefined();
    expect(await errorCode(member.as.mutation(api.meetings.respondToProposal, { requestId, accept: true }))).toBe("INVALID_TRANSITION");
  });

  test("expired, revoked, malformed and unknown links are rejected with safe states", async () => {
    const { t, admin, member, profileId } = await world();
    const { requestId, token } = await requestWithLink(t, admin.as, member.as, profileId);
    expect(await t.mutation(api.meetingOwner.open, { token: "not-a-token" })).toEqual({ state: "invalid" });
    expect(await t.mutation(api.meetingOwner.open, { token: "A".repeat(43) })).toEqual({ state: "invalid" });
    expect(await t.mutation(api.meetingOwner.respond, { token: "A".repeat(43), action: "accept" })).toEqual({ ok: false, state: "invalid" });

    await t.run(async (ctx) => {
      for (const tk of await ctx.db.query("meetingResponseTokens").collect()) await ctx.db.patch(tk._id, { expiresAt: Date.now() - 1 });
    });
    expect(await t.mutation(api.meetingOwner.open, { token })).toEqual({ state: "expired" });
    expect(await t.mutation(api.meetingOwner.respond, { token, action: "accept" })).toEqual({ ok: false, state: "expired" });
    // A request past its response deadline (not yet swept) reads as expired, not "already answered".
    await t.run(async (ctx) => {
      for (const tk of await ctx.db.query("meetingResponseTokens").collect()) await ctx.db.patch(tk._id, { expiresAt: Date.now() + 3600_000 });
      await ctx.db.patch(requestId, { deadlineAt: Date.now() - 1 });
    });
    expect(await t.mutation(api.meetingOwner.open, { token })).toEqual({ state: "expired" });
    await t.run((ctx) => ctx.db.patch(requestId, { deadlineAt: Date.now() + 3600_000 }));

    const fresh = tokenFromUrl((await admin.as.mutation(api.meetingAdmin.manualLink, { requestId })).url);
    expect((await t.mutation(api.meetingOwner.open, { token: fresh })).state).toBe("ok");
    await admin.as.mutation(api.meetingAdmin.revokeLinks, { requestId, reason: "Owner asked us to stop" });
    expect(await t.mutation(api.meetingOwner.open, { token: fresh })).toEqual({ state: "revoked" });
    expect(await t.mutation(api.meetingOwner.respond, { token: fresh, action: "accept" })).toEqual({ ok: false, state: "revoked" });
    expect((await getReq(t, requestId)).status).toBe("pending_owner_response");
  });

  test("a token only ever reaches its own request", async () => {
    const { t, plans, admin, member, profileId } = await world();
    const other = await createUser(t, { email: "other@test.local", name: "Other Member" });
    await subscribe(t, other.as, plans.vip);
    const a = await requestWithLink(t, admin.as, member.as, profileId, 0);
    const b = await requestWithLink(t, admin.as, other.as, profileId, 4);
    const viewA = await t.mutation(api.meetingOwner.open, { token: a.token });
    expect(viewA.state === "ok" && viewA.view.requestedStartAt).toBe(a.startAt);
    expect(JSON.stringify(viewA)).not.toContain("Other");
    await t.mutation(api.meetingOwner.respond, { token: a.token, action: "decline" });
    expect((await getReq(t, a.requestId)).status).toBe("declined");
    expect((await getReq(t, b.requestId)).status).toBe("pending_owner_response");
    // The respond API takes no request or profile id at all: only the token decides.
  });

  test("double booking is prevented when the owner accepts two requests for the same time", async () => {
    const { t, plans, admin, member, profileId } = await world();
    const other = await createUser(t, { email: "other@test.local", name: "Other Member" });
    await subscribe(t, other.as, plans.vip);
    const a = await requestWithLink(t, admin.as, member.as, profileId, 0);
    const b = await requestWithLink(t, admin.as, other.as, profileId, 0);
    expect(b.startAt).toBe(a.startAt);
    expect(await t.mutation(api.meetingOwner.respond, { token: a.token, action: "accept" })).toEqual({ ok: true, status: "confirmed" });
    expect(await t.mutation(api.meetingOwner.respond, { token: b.token, action: "accept" })).toEqual({ ok: false, state: "slot_taken" });
    expect((await getReq(t, b.requestId)).status).toBe("pending_owner_response");
    // Proposing the taken time (or one inside its buffer) is refused too.
    expect(await t.mutation(api.meetingOwner.respond, { token: b.token, action: "propose", startAt: a.startAt + 15 * 60 * 1000 })).toMatchObject({ ok: false, code: "SLOT_TAKEN" });
    expect(await t.mutation(api.meetingOwner.respond, { token: b.token, action: "propose", startAt: a.startAt + 2 * HOUR })).toEqual({ ok: true, status: "pending_subscriber_confirmation" });
  });

  test("acceptance re-checks the subscriber: a lapsed membership closes the request", async () => {
    const { t, admin, member, profileId } = await world();
    const { requestId, token } = await requestWithLink(t, admin.as, member.as, profileId);
    await expireSubscriptions(t, member.id);
    expect(await t.mutation(api.meetingOwner.respond, { token, action: "accept" })).toEqual({ ok: false, state: "closed" });
    expect(await getReq(t, requestId)).toMatchObject({ status: "expired", closedReason: "subscription_lapsed" });
  });

  test("response attempts are rate-limited per link", async () => {
    const { t, admin, member, profileId } = await world();
    const { token } = await requestWithLink(t, admin.as, member.as, profileId);
    for (let i = 0; i < 10; i++) {
      const res = await t.mutation(api.meetingOwner.respond, { token, action: "propose", startAt: 1 });
      expect(res).toMatchObject({ ok: false, state: "invalid_input" });
    }
    expect(await t.mutation(api.meetingOwner.respond, { token, action: "accept" })).toEqual({ ok: false, state: "rate_limited" });
  });

  test("raw tokens are never stored", async () => {
    const { t, admin, member, profileId } = await world();
    const { token } = await requestWithLink(t, admin.as, member.as, profileId);
    const dump = await t.run(async (ctx) => {
      const tables = ["meetingRequests", "meetingResponseTokens", "meetingNotifications", "meetingAuditLogs", "auditLogs", "rateLimits"] as const;
      const rows: unknown[] = [];
      for (const table of tables) rows.push(...(await ctx.db.query(table).collect()));
      rows.push(...(await ctx.db.system.query("_scheduled_functions").collect()));
      return JSON.stringify(rows);
    });
    expect(dump).not.toContain(token);
  });
});
