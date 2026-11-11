import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { inquiryAttachmentUrl, signImageGrant } from "./lib/imageTokens";
import { containsContactDetails } from "./lib/inquiries";
import {
  createUser,
  errorCode,
  expireSubscriptions,
  fetchImage,
  insertProfile,
  seedPlans,
  setup,
  storeTestImage,
  stubFetch,
  subscribe,
  type As,
  type T,
} from "./testHelpers.test-utils";

async function world() {
  const t = setup();
  const plans = await seedPlans(t);
  const admin = await createUser(t, { email: "admin@test.local", role: "admin", name: "Admin Abebe" });
  const profileId = await insertProfile(t, admin.id, { name: "Selam", category: "SUPER_VVIP" });
  const member = await createUser(t, { email: "member@test.local", name: "Super Member" });
  await subscribe(t, member.as, plans.superVvip);
  return { t, plans, admin, member, profileId };
}

async function memberWith(t: T, plans: Awaited<ReturnType<typeof seedPlans>>, plan: "vip" | "vvip" | "superVvip", email: string) {
  const u = await createUser(t, { email });
  await subscribe(t, u.as, plans[plan]);
  return u;
}

const credits = (t: T, userId: Id<"users">) =>
  t.run(async (ctx) => (await ctx.db.query("contactCredits").withIndex("by_user", (q) => q.eq("userId", userId)).collect()).map((c) => c.remainingCredits));

const messages = (t: T) => t.run((ctx) => ctx.db.query("profileInquiryMessages").collect());

afterEach(() => {
  vi.useRealTimers();
});

describe("profile inquiries: member entitlement", () => {
  test("1. an active Super VVIP member creates an inquiry; repeating returns the same conversation", async () => {
    const { t, member, profileId } = await world();
    const first = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Is this profile currently available?" });
    expect(first.created).toBe(true);
    const again = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId });
    expect(again).toEqual({ conversationId: first.conversationId, created: false });

    const mine = await member.as.query(api.profileInquiries.getMyProfileInquiries, {});
    expect(mine.eligible).toBe(true);
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0].profile.displayName).toBe("Selam");
    expect(mine.items[0].profile.ref).toMatch(/^HH-[A-Z0-9]{6}$/);
    expect(mine.items[0].status).toBe("open");
    expect((await messages(t)).map((m) => m.content)).toEqual(["Is this profile currently available?"]);
    const status = await member.as.query(api.profileInquiries.inquiryStatusForProfile, { profileId });
    expect(status).toEqual({ signedIn: true, eligible: true, conversationId: first.conversationId });
  });

  test("3. members can only inquire about profiles they may view", async () => {
    const { t, admin, member } = await world();
    for (const status of ["draft", "hidden", "archived"] as const) {
      const pid = await insertProfile(t, admin.id, { status });
      expect(await errorCode(member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId: pid }))).toBe("NOT_AVAILABLE");
    }
    const minor = await insertProfile(t, admin.id, { dob: "2015-01-01" });
    expect(await errorCode(member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId: minor }))).toBe("NOT_AVAILABLE");
    expect(await errorCode(member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId: "not-an-id" }))).toBe("NOT_AVAILABLE");
  });

  test("4/5. active VIP and VVIP members can inquire on covered tiers, not uncovered higher tiers or someone else's chat", async () => {
    const { t, plans, member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Hi" });
    const vipProfile = await insertProfile(t, member.id, { category: "VIP" });
    const vvipProfile = await insertProfile(t, member.id, { category: "VVIP" });
    for (const plan of ["vip", "vvip"] as const) {
      const other = await memberWith(t, plans, plan, `${plan}@test.local`);
      const covered = await other.as.mutation(api.profileInquiries.createProfileInquiry, { profileId: vipProfile, message: "Question" });
      expect(covered.created).toBe(true);
      expect(typeof (await other.as.mutation(api.profileInquiries.generateProfileInquiryUploadUrl, {}))).toBe("string");
      // VIP cannot inquire about VVIP or Super VVIP profiles; VVIP cannot inquire about Super VVIP.
      if (plan === "vip") {
        expect(await errorCode(other.as.mutation(api.profileInquiries.createProfileInquiry, { profileId: vvipProfile }))).toBe("NOT_AVAILABLE");
      } else {
        const vvipOwn = await other.as.mutation(api.profileInquiries.createProfileInquiry, { profileId: vvipProfile, message: "VVIP question" });
        expect(vvipOwn.created).toBe(true);
      }
      expect(await errorCode(other.as.mutation(api.profileInquiries.createProfileInquiry, { profileId }))).toBe("NOT_AVAILABLE");
      // Someone else's conversation stays invisible regardless of tier.
      expect(await errorCode(other.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "x" }))).toBe("NOT_FOUND");
      const status = await other.as.query(api.profileInquiries.inquiryStatusForProfile, { profileId: vipProfile });
      expect(status.eligible).toBe(true);
      expect(await other.as.query(api.profileInquiries.showMyProfileInquiries, {})).toBe(true);
    }
    // Members without any subscription, and signed-out visitors.
    const free = await createUser(t, { email: "free@test.local" });
    expect(await errorCode(free.as.mutation(api.profileInquiries.createProfileInquiry, { profileId }))).toBe("INQUIRY_TIER_REQUIRED");
    expect(await errorCode(free.as.mutation(api.profileInquiries.generateProfileInquiryUploadUrl, {}))).toBe("INQUIRY_TIER_REQUIRED");
    expect(await errorCode(t.mutation(api.profileInquiries.createProfileInquiry, { profileId }))).toBe("UNAUTHENTICATED");
  });

  test("4/5. a Super VVIP conversation about a Super VVIP profile cannot be continued after downgrading to VVIP", async () => {
    const { t, plans, member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Hi" });
    // Replace the Super VVIP subscription with a VVIP one (uncovered category).
    await t.run(async (ctx) => {
      for (const s of await ctx.db.query("subscriptions").withIndex("by_user", (q) => q.eq("userId", member.id)).collect()) {
        await ctx.db.patch(s._id, { status: "replaced" });
      }
    });
    await subscribe(t, member.as, plans.vvip);
    expect(await errorCode(member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Again" }))).toBe("INQUIRY_TIER_REQUIRED");
    const view = await member.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId });
    expect(view?.canSend).toBe(false);
  });

  test("6/13. an expired or cancelled Super VVIP keeps read-only history but cannot send", async () => {
    const { t, admin, member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Hello" });
    await admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Hello! How can we help?" });
    await expireSubscriptions(t, member.id);

    expect(await errorCode(member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "More" }))).toBe("INQUIRY_TIER_REQUIRED");
    expect(await errorCode(member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId }))).toBe("INQUIRY_TIER_REQUIRED");
    const view = await member.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId });
    expect(view?.messages).toHaveLength(2);
    expect(view?.canSend).toBe(false);
    const mine = await member.as.query(api.profileInquiries.getMyProfileInquiries, {});
    expect(mine.eligible).toBe(false);
    expect(mine.items).toHaveLength(1);
    expect(await member.as.query(api.profileInquiries.showMyProfileInquiries, {})).toBe(true); // history stays reachable
    expect(await member.as.mutation(api.profileInquiries.markProfileInquiryAsRead, { conversationId })).toBe(1);

    // Cancelled behaves the same.
    const { t: t2, member: m2, profileId: p2 } = await world();
    const c2 = await m2.as.mutation(api.profileInquiries.createProfileInquiry, { profileId: p2, message: "Hi" });
    await t2.run(async (ctx) => {
      for (const s of await ctx.db.query("subscriptions").withIndex("by_user", (q) => q.eq("userId", m2.id)).collect()) {
        await ctx.db.patch(s._id, { status: "cancelled", cancelledAt: Date.now() });
      }
    });
    expect(await errorCode(m2.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId: c2.conversationId, content: "x" }))).toBe("INQUIRY_TIER_REQUIRED");
    expect((await m2.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId: c2.conversationId }))?.messages).toHaveLength(1);
  });
});

describe("profile inquiries: conversation flow", () => {
  test("2/11. member and admin exchange messages; statuses, read receipts and unread counters update", async () => {
    const { t, admin, member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Can you tell me more about this profile?" });

    expect(await admin.as.query(api.profileInquiries.adminProfileInquiryUnreadCount, {})).toBe(1);
    const inbox = await admin.as.query(api.profileInquiries.listAdminProfileInquiries, {});
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ status: "open", unread: 1, member: { name: "Super Member", email: "member@test.local" } });

    await admin.as.mutation(api.profileInquiries.markProfileInquiryAsRead, { conversationId });
    expect(await admin.as.query(api.profileInquiries.adminProfileInquiryUnreadCount, {})).toBe(0);
    let view = await member.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId });
    expect(view?.messages[0]).toMatchObject({ mine: true, isRead: true, senderRole: "member" });

    await admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Yes, she is active this month." });
    expect(await member.as.query(api.profileInquiries.getMyProfileInquiryUnreadCount, {})).toBe(1);
    view = await member.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId });
    expect(view?.status).toBe("pending");
    expect(view?.messages[1]).toMatchObject({ mine: false, senderRole: "admin", isRead: false, senderName: null });
    expect(view?.member).toBeNull();

    await member.as.mutation(api.profileInquiries.markProfileInquiryAsRead, { conversationId });
    expect(await member.as.query(api.profileInquiries.getMyProfileInquiryUnreadCount, {})).toBe(0);

    await member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Thanks!" });
    const adminView = await admin.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId });
    expect(adminView?.status).toBe("open");
    expect(adminView?.side).toBe("admin");
    expect(adminView?.messages.map((m) => [m.senderRole, m.senderName])).toEqual([
      ["member", null],
      ["admin", "Admin Abebe"],
      ["member", null],
    ]);
    expect(adminView?.member).toMatchObject({
      name: "Super Member",
      email: "member@test.local",
      eligible: true,
      subscription: { tier: "SUPER_VVIP", status: "active" },
    });
    // Nothing beyond the whitelisted panel.
    expect(Object.keys(adminView!.member!).sort()).toEqual(["_id", "accountStatus", "eligible", "email", "name", "subscription"]);
  });

  test("message validation: empty and over-long messages are rejected; content is stored verbatim", async () => {
    const { member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId });
    expect(await errorCode(member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "   " }))).toBe("EMPTY_MESSAGE");
    expect(await errorCode(member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "x".repeat(2001) }))).toBe("MESSAGE_TOO_LONG");
    await member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "<script>alert(1)</script>" });
    const view = await member.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId });
    expect(view?.messages[0].content).toBe("<script>alert(1)</script>"); // rendered as text by the UI, never as HTML
  });

  test("rate limiting caps member messages", async () => {
    const { member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId });
    for (let i = 0; i < 20; i++) await member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: `q${i}` });
    expect(await errorCode(member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "one more" }))).toBe("RATE_LIMITED");
  });

  test("13. resolved inquiries refuse member messages; a new inquiry can be started; admins can reopen", async () => {
    const { admin, member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Hi" });
    await admin.as.mutation(api.profileInquiries.updateProfileInquiryStatus, { conversationId, status: "resolved" });
    expect(await errorCode(member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "x" }))).toBe("INQUIRY_RESOLVED");
    expect((await member.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId }))?.canSend).toBe(false);

    const next = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId });
    expect(next.created).toBe(true);
    expect(next.conversationId).not.toBe(conversationId);

    await admin.as.mutation(api.profileInquiries.updateProfileInquiryStatus, { conversationId, status: "open" });
    await member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Reopened" });
    const filtered = await admin.as.query(api.profileInquiries.listAdminProfileInquiries, { status: "open" });
    expect(filtered.map((c) => c._id).sort()).toEqual([conversationId, next.conversationId].sort());
  });
});

describe("profile inquiries: isolation and staff authorization", () => {
  test("7. members cannot read or act on another member's conversation", async () => {
    const { t, plans, member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Private question" });
    const other = await memberWith(t, plans, "superVvip", "other@test.local");
    expect(await other.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId })).toBeNull();
    expect(await errorCode(other.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "x" }))).toBe("NOT_FOUND");
    expect(await errorCode(other.as.mutation(api.profileInquiries.markProfileInquiryAsRead, { conversationId }))).toBe("NOT_FOUND");
    expect((await other.as.query(api.profileInquiries.getMyProfileInquiries, {})).items).toHaveLength(0);
    // Manipulated ids
    expect(await other.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId: "garbage" })).toBeNull();
    expect(await other.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId: profileId })).toBeNull();
    expect(await t.query(api.profileInquiries.getProfileInquiryMessages, { conversationId })).toBeNull();
  });

  test("8. customers and moderators cannot use the admin inbox", async () => {
    const { t, member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Hi" });
    const moderator = await createUser(t, { email: "mod@test.local", role: "moderator" });
    for (const who of [member.as, moderator.as] as As[]) {
      expect(await errorCode(who.query(api.profileInquiries.listAdminProfileInquiries, {}))).toBe("FORBIDDEN");
      expect(await errorCode(who.query(api.profileInquiries.adminProfileInquiryUnreadCount, {}))).toBe("FORBIDDEN");
      expect(await errorCode(who.query(api.profileInquiries.listProfileInquiryAssignees, {}))).toBe("FORBIDDEN");
      expect(await errorCode(who.mutation(api.profileInquiries.updateProfileInquiryStatus, { conversationId, status: "resolved" }))).toBe("FORBIDDEN");
      expect(await errorCode(who.mutation(api.profileInquiries.assignProfileInquiry, { conversationId, adminId: null }))).toBe("FORBIDDEN");
    }
    expect(await errorCode(t.query(api.profileInquiries.listAdminProfileInquiries, {}))).toBe("UNAUTHENTICATED");
  });

  test("9. only inquiry staff reply as admin; a member never posts as admin", async () => {
    const { t, admin, member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Hi" });
    const moderator = await createUser(t, { email: "mod@test.local", role: "moderator" });
    expect(await errorCode(moderator.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "I am staff" }))).toBe("NOT_FOUND");
    expect(await moderator.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId })).toBeNull();

    const superAdmin = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    await superAdmin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Super admin here" });
    await admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Admin here" });
    await member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Member here" });
    const rows = await messages(t);
    expect(rows.map((m) => [m.content, m.senderRole])).toEqual([
      ["Hi", "member"],
      ["Super admin here", "admin"],
      ["Admin here", "admin"],
      ["Member here", "member"],
    ]);
    expect(rows[0].senderId).toBe(member.id);
  });

  test("assignment is limited to active inquiry staff and audited", async () => {
    const { t, admin, member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Hi" });
    const moderator = await createUser(t, { email: "mod@test.local", role: "moderator" });
    expect(await errorCode(admin.as.mutation(api.profileInquiries.assignProfileInquiry, { conversationId, adminId: moderator.id }))).toBe("INVALID_ASSIGNEE");
    expect(await errorCode(admin.as.mutation(api.profileInquiries.assignProfileInquiry, { conversationId, adminId: member.id }))).toBe("INVALID_ASSIGNEE");
    await admin.as.mutation(api.profileInquiries.assignProfileInquiry, { conversationId, adminId: admin.id });
    const mine = await admin.as.query(api.profileInquiries.listAdminProfileInquiries, { assignedToMe: true });
    expect(mine).toHaveLength(1);
    expect(mine[0].assignee?._id).toBe(admin.id);
    const assignees = await admin.as.query(api.profileInquiries.listProfileInquiryAssignees, {});
    expect(assignees.map((a) => a._id)).toContain(admin.id);
    expect(assignees.map((a) => a._id)).not.toContain(moderator.id);
    await admin.as.mutation(api.profileInquiries.updateProfileInquiryStatus, { conversationId, status: "resolved" });
    const logs = await t.run((ctx) => ctx.db.query("auditLogs").collect());
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["inquiry.assigned", "inquiry.status_changed"]));
  });

  test("search matches member email and profile reference", async () => {
    const { admin, member, profileId } = await world();
    await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Hi" });
    const ref = `HH-${profileId.slice(-6).toUpperCase()}`;
    expect(await admin.as.query(api.profileInquiries.listAdminProfileInquiries, { search: "member@test" })).toHaveLength(1);
    expect(await admin.as.query(api.profileInquiries.listAdminProfileInquiries, { search: ref.toLowerCase() })).toHaveLength(1);
    expect(await admin.as.query(api.profileInquiries.listAdminProfileInquiries, { search: "selam" })).toHaveLength(1);
    expect(await admin.as.query(api.profileInquiries.listAdminProfileInquiries, { search: "nobody" })).toHaveLength(0);
  });
});

describe("profile inquiries: contact unlock separation", () => {
  test("10. inquiries never consume contact credits or create unlocks", async () => {
    const { t, admin, member, profileId } = await world();
    const before = await credits(t, member.id);
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "How can I contact this person?" });
    await member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "What is the process?" });
    await admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Use Unlock contact on the profile page." });
    expect(await credits(t, member.id)).toEqual(before);
    expect(await t.run((ctx) => ctx.db.query("contactUnlocks").collect())).toHaveLength(0);
    const status = await member.as.query(api.unlocks.statusForProfile, { profileId });
    expect(status).not.toHaveProperty("contact.phone");
  });

  test("admin replies with contact details need an unlock or an audited override", async () => {
    const { t, admin, member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Number?" });
    expect(await errorCode(admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Call +251 911 000 111" }))).toBe("CONTACT_DISCLOSURE");
    expect(await errorCode(admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Write to her@example.com" }))).toBe("CONTACT_DISCLOSURE");
    expect(await errorCode(admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "t.me/someone", disclosureOverride: { reason: "" } }))).toBe("CONTACT_DISCLOSURE");
    await admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, {
      conversationId,
      content: "Call +251 911 000 111",
      disclosureOverride: { reason: "Profile owner asked us to pass this on" },
    });
    // After a normal unlock, sharing is allowed (and still logged).
    await member.as.mutation(api.unlocks.unlock, { profileId });
    await admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Call +251 911 000 111" });
    const logs = await t.run((ctx) => ctx.db.query("auditLogs").collect());
    const override = logs.find((l) => l.action === "inquiry.contact_disclosure_override");
    expect(override?.metadata).toMatchObject({ reason: "Profile owner asked us to pass this on" });
    expect(JSON.stringify(override?.metadata)).not.toContain("911");
    expect(logs.some((l) => l.action === "inquiry.contact_shared_unlocked")).toBe(true);
  });

  test("contact detection", () => {
    expect(containsContactDetails("Is she available this week?")).toBe(false);
    expect(containsContactDetails("She is 27 and lives in Bole")).toBe(false);
    expect(containsContactDetails("0911 223 344")).toBe(true);
    expect(containsContactDetails("ping @selam_habesha")).toBe(true);
    expect(containsContactDetails("wa.me/251911")).toBe(true);
  });
});

describe("profile inquiries: attachments", () => {
  test("12. image attachments are validated, single-use and served privately", async () => {
    const { t, plans, admin, member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId });
    expect(typeof (await member.as.mutation(api.profileInquiries.generateProfileInquiryUploadUrl, {}))).toBe("string");

    const pdf = await storeTestImage(t, "application/pdf");
    expect(await errorCode(member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, storageId: pdf }))).toBe("INVALID_ATTACHMENT");
    const huge = await t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: "image/png" })));
    expect(await errorCode(member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, storageId: huge }))).toBe("INVALID_ATTACHMENT");

    const img = await storeTestImage(t, "image/png");
    await member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, storageId: img, content: "Is this her?" });
    expect(await errorCode(member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, storageId: img }))).toBe("INVALID_ATTACHMENT");

    const view = await member.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId, bucket: 0 });
    const msg = view!.messages[0];
    expect(msg.messageType).toBe("image");
    expect(msg.imageUrl).toContain("/inquiry-attachment?t=");
    expect(msg.imageUrl).not.toContain("/api/storage/");
    const ok = await fetchImage(t, msg.imageUrl!);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("private, no-store");

    const adminView = await admin.as.query(api.profileInquiries.getProfileInquiryMessages, { conversationId, bucket: 0 });
    expect((await fetchImage(t, adminView!.messages[0].imageUrl!)).status).toBe(200);

    // A validly signed token for someone who does not own the conversation is refused.
    const other = await memberWith(t, plans, "superVvip", "other@test.local");
    const foreign = await inquiryAttachmentUrl(other.id, msg._id, img, Date.now() + 60_000);
    expect((await fetchImage(t, foreign)).status).toBe(404);
    // Expired, tampered and wrong-route tokens.
    const expired = await inquiryAttachmentUrl(member.id, msg._id, img, Date.now() - 1);
    expect((await fetchImage(t, expired)).status).toBe(403);
    // Tamper with a signature character in the middle (the last base64 character only carries padding bits).
    const tampered = new URL(msg.imageUrl!);
    const [payloadPart, sigPart] = tampered.searchParams.get("t")!.split(".");
    const flipped = sigPart.slice(0, 10) + (sigPart[10] === "A" ? "B" : "A") + sigPart.slice(11);
    tampered.searchParams.set("t", `${payloadPart}.${flipped}`);
    expect((await fetchImage(t, tampered.toString())).status).toBe(403);
    const asImg = msg.imageUrl!.replace("/inquiry-attachment?", "/img?");
    expect((await fetchImage(t, asImg)).status).toBe(403);
    // Profile-image tokens are not accepted for attachments.
    const preview = await signImageGrant({ kind: "p", profileId, storageId: img });
    expect((await fetchImage(t, `${process.env.CONVEX_SITE_URL}/inquiry-attachment?t=${encodeURIComponent(preview)}`)).status).toBe(403);

    // Closing the account purges the conversation and revokes the URL.
    await member.as.mutation(api.users.closeMyAccount, { confirm: "CLOSE" });
    expect((await fetchImage(t, msg.imageUrl!)).status).toBe(404);
    expect(await t.run((ctx) => ctx.db.query("profileInquiries").collect())).toHaveLength(0);
    expect(await messages(t)).toHaveLength(0);
    expect(await t.run((ctx) => ctx.storage.get(img))).toBeNull();
  });

  test("13. account closure removes the member's inquiry history", async () => {
    const { t, admin, member, profileId } = await world();
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Hi" });
    await admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Hello" });
    await member.as.mutation(api.users.closeMyAccount, { confirm: "CLOSE" });
    expect(await admin.as.query(api.profileInquiries.listAdminProfileInquiries, {})).toHaveLength(0);
    const logs = await t.run((ctx) => ctx.db.query("auditLogs").collect());
    expect(logs.some((l) => l.action === "inquiry.account_purged")).toBe(true);
  });
});

describe("profile inquiries: notifications", () => {
  test("a burst of admin replies sends at most one email, only while unread", async () => {
    vi.useFakeTimers();
    const { t, admin, member, profileId } = await world();
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM = "Concierge <hello@test.local>";
    const calls = stubFetch();
    try {
      const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Hi" });
      for (const text of ["One", "Two", "Three"]) await admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: text });
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      const replyEmails = calls.filter((c) => c.url.includes("resend.com") && String(c.body?.subject).includes("New reply"));
      expect(replyEmails).toHaveLength(1);
      expect(replyEmails[0].raw).not.toContain("Three"); // never includes message text
      expect(replyEmails[0].body?.to).toEqual(["member@test.local"]);

      // Read before the delay elapses: no email.
      await admin.as.mutation(api.profileInquiries.updateProfileInquiryStatus, { conversationId, status: "pending" });
      await t.run((ctx) => ctx.db.patch(conversationId, { memberEmailedAt: undefined }));
      await admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Four" });
      await member.as.mutation(api.profileInquiries.markProfileInquiryAsRead, { conversationId });
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      expect(calls.filter((c) => c.url.includes("resend.com") && String(c.body?.subject).includes("New reply"))).toHaveLength(1);
    } finally {
      delete process.env.RESEND_API_KEY;
      delete process.env.EMAIL_FROM;
    }
  });

  test("Telegram: staff get one ping per burst of member messages, members one per burst of replies; no message text", async () => {
    vi.useFakeTimers();
    const { t, admin, member, profileId } = await world();
    process.env.TELEGRAM_BOT_TOKEN = "123:test";
    process.env.SITE_URL = "https://meethabesha.test";
    const calls = stubFetch();
    const link = (userId: Id<"users">, telegramUserId: string) =>
      t.run((ctx) => ctx.db.insert("telegramAccounts", { userId, telegramUserId, locale: "en", notifications: true, linkedVia: "website", linkedAt: Date.now() }));
    await link(admin.id, "1001");
    await link(member.id, "2002");
    // Inquiry pings only (setup also sends a payment notice).
    const sent = (chat: string) => calls.filter((c) => c.method === "sendMessage" && String(c.body?.chat_id) === chat && c.raw.includes("/inquiries/"));
    try {
      const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Secret question" });
      await member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Another" });
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      expect(sent("1001")).toHaveLength(1);
      expect(sent("1001")[0].raw).not.toContain("Secret question");
      expect(sent("1001")[0].raw).toContain(`/admin/inquiries/${conversationId}`);

      for (const text of ["One", "Two"]) await admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: text });
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      expect(sent("2002")).toHaveLength(1);
      expect(sent("2002")[0].raw).toContain(`/dashboard/inquiries/${conversationId}`);

      // After staff read it, the next member message pings again.
      await admin.as.mutation(api.profileInquiries.markProfileInquiryAsRead, { conversationId });
      await member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Thanks" });
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      expect(sent("1001")).toHaveLength(2);
    } finally {
      delete process.env.TELEGRAM_BOT_TOKEN;
      delete process.env.SITE_URL;
    }
  });
});
