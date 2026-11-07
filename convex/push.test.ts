import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { inquiryReplyPayload, isValidEndpoint } from "./lib/push";
import { createUser, errorCode, insertProfile, seedPlans, setup, subscribe, type T } from "./testHelpers.test-utils";

const SUB = { endpoint: "https://fcm.googleapis.com/fcm/send/abc123", p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };

const rows = (t: T) => t.run((ctx) => ctx.db.query("pushSubscriptions").collect());

const pushJobs = (t: T) =>
  t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).filter((j) => j.name.includes("pushSend")));

describe("web push subscriptions", () => {
  test("requires sign-in and valid subscription data", async () => {
    const t = setup();
    expect(await errorCode(t.mutation(api.push.savePushSubscription, SUB))).toBe("UNAUTHENTICATED");
    const u = await createUser(t, { email: "u@test.local" });
    expect(await errorCode(u.as.mutation(api.push.savePushSubscription, { ...SUB, endpoint: "http://insecure.example/x" }))).toBe("INVALID_SUBSCRIPTION");
    expect(await errorCode(u.as.mutation(api.push.savePushSubscription, { ...SUB, auth: "<script>" }))).toBe("INVALID_SUBSCRIPTION");
    expect(isValidEndpoint("https://localhost/x")).toBe(false);
    expect(isValidEndpoint(`https://push.example/${"x".repeat(1100)}`)).toBe(false);
  });

  test("one row per endpoint; a device moves to the account that signs in on it", async () => {
    const t = setup();
    const a = await createUser(t, { email: "a@test.local" });
    const b = await createUser(t, { email: "b@test.local" });
    await a.as.mutation(api.push.savePushSubscription, SUB);
    await a.as.mutation(api.push.savePushSubscription, SUB);
    expect(await rows(t)).toHaveLength(1);
    expect((await a.as.query(api.push.myPushStatus, { endpoint: SUB.endpoint })).subscribed).toBe(true);

    await b.as.mutation(api.push.savePushSubscription, SUB);
    const [row] = await rows(t);
    expect(row.userId).toBe(b.id);
    expect((await a.as.query(api.push.myPushStatus, { endpoint: SUB.endpoint })).subscribed).toBe(false);

    // A cannot remove B's device.
    await a.as.mutation(api.push.removePushSubscription, { endpoint: SUB.endpoint });
    expect(await rows(t)).toHaveLength(1);
    await b.as.mutation(api.push.removePushSubscription, { endpoint: SUB.endpoint });
    expect(await rows(t)).toHaveLength(0);
  });

  test("closing the account removes its subscriptions", async () => {
    const t = setup();
    const u = await createUser(t, { email: "u@test.local" });
    await u.as.mutation(api.push.savePushSubscription, SUB);
    await u.as.mutation(api.users.closeMyAccount, { confirm: "CLOSE" });
    expect(await rows(t)).toHaveLength(0);
  });

  test("push config is hidden until VAPID keys are set", async () => {
    const t = setup();
    delete process.env.VAPID_PUBLIC_KEY;
    expect((await t.query(api.push.pushConfig, {})).publicKey).toBeNull();
    process.env.VAPID_PUBLIC_KEY = "BPublicKey";
    process.env.VAPID_PRIVATE_KEY = "private";
    try {
      expect((await t.query(api.push.pushConfig, {})).publicKey).toBe("BPublicKey");
    } finally {
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
    }
  });

  test("failed deliveries are counted; gone subscriptions are dropped", async () => {
    const t = setup();
    const u = await createUser(t, { email: "u@test.local" });
    const id = await u.as.mutation(api.push.savePushSubscription, SUB);
    await t.mutation(internal.push.recordResult, { id, ok: false, gone: false });
    expect((await rows(t))[0].failures).toBe(1);
    await t.mutation(internal.push.recordResult, { id, ok: true, gone: false });
    expect((await rows(t))[0].failures).toBe(0);
    await t.mutation(internal.push.recordResult, { id, ok: false, gone: true });
    expect(await rows(t)).toHaveLength(0);
  });
});

describe("web push for concierge replies", () => {
  test("one push per burst of admin replies; none for member messages; payload has no message text", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const profileId = await insertProfile(t, admin.id, { category: "SUPER_VVIP" });
    const member = await createUser(t, { email: "m@test.local" });
    await subscribe(t, member.as, plans.superVvip);
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId, message: "Secret question" });
    await member.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Another" });
    expect(await pushJobs(t)).toHaveLength(0);

    for (const text of ["Reply one", "Reply two"]) await admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: text });
    expect(await pushJobs(t)).toHaveLength(1);

    await member.as.mutation(api.profileInquiries.markProfileInquiryAsRead, { conversationId });
    await admin.as.mutation(api.profileInquiries.sendProfileInquiryMessage, { conversationId, content: "Reply three" });
    const jobs = await pushJobs(t);
    expect(jobs).toHaveLength(2);
    expect(jobs[0].args[0]).toEqual({ conversationId });

    const payload = JSON.stringify(inquiryReplyPayload(conversationId));
    expect(payload).not.toMatch(/Reply|Secret/);
    expect(inquiryReplyPayload(conversationId).url).toBe(`/dashboard/inquiries/${conversationId}`);
  });

  test("subscriptionsFor only returns the conversation owner's active devices", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const profileId = await insertProfile(t, admin.id, { category: "SUPER_VVIP" });
    const member = await createUser(t, { email: "m@test.local" });
    const other = await createUser(t, { email: "o@test.local" });
    await subscribe(t, member.as, plans.superVvip);
    const { conversationId } = await member.as.mutation(api.profileInquiries.createProfileInquiry, { profileId });
    await member.as.mutation(api.push.savePushSubscription, SUB);
    await other.as.mutation(api.push.savePushSubscription, { ...SUB, endpoint: "https://fcm.googleapis.com/fcm/send/other" });
    const subs = await t.query(internal.push.subscriptionsFor, { conversationId });
    expect(subs.map((s) => s.endpoint)).toEqual([SUB.endpoint]);
    await t.run((ctx) => ctx.db.patch(member.id, { status: "suspended" }));
    expect(await t.query(internal.push.subscriptionsFor, { conversationId })).toHaveLength(0);
  });
});
