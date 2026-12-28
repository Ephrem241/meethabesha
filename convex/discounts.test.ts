import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { createUser, seedPlans, setup } from "./testHelpers.test-utils";

const HOUR = 60 * 60 * 1000;
const base = { title: "Genna sale", percent: 20, tiers: [], startsAt: null, endsAt: null, isActive: true };

async function world() {
  const t = setup();
  const plans = await seedPlans(t);
  const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
  const customer = await createUser(t, { email: "c@test.local" });
  const shown = async () => Object.fromEntries((await t.query(api.plans.listActive, {})).map((p) => [p.code, p.price]));
  const start = async (planId = plans.vip) => {
    const { reference } = await customer.as.mutation(api.payments.start, { planId });
    return (await customer.as.query(api.payments.getMyPayment, { reference }))!;
  };
  return { t, plans, admin, customer, shown, start };
}

const REGULAR = { vip: 99, vvip: 199, "super-vvip": 349 };

afterEach(() => void vi.useRealTimers());

describe("discounts", () => {
  test("admins create, edit, pause and delete a discount; prices follow", async () => {
    const { t, admin, shown } = await world();
    const id = await admin.as.mutation(api.discounts.create, { ...base, title: "  Genna sale " });
    expect(await shown()).toEqual({ vip: 79, vvip: 159, "super-vvip": 279 });
    expect((await t.query(api.plans.listActive, {}))[0]).toMatchObject({ originalPrice: 99, discount: { title: "Genna sale", percent: 20, endsAt: null } });

    await admin.as.mutation(api.discounts.update, { id, ...base, percent: 50, tiers: ["SUPER_VVIP"] });
    expect(await shown()).toEqual({ ...REGULAR, "super-vvip": 175 });
    await admin.as.mutation(api.discounts.setActive, { id, isActive: false });
    expect(await shown()).toEqual(REGULAR);
    await admin.as.mutation(api.discounts.setActive, { id, isActive: true });
    expect((await admin.as.query(api.discounts.list, {}))[0]).toMatchObject({ _id: id, percent: 50, tiers: ["SUPER_VVIP"], isActive: true });

    await admin.as.mutation(api.discounts.remove, { id });
    expect(await shown()).toEqual(REGULAR);
    expect(await admin.as.query(api.discounts.list, {})).toEqual([]);
    const log = await t.run((ctx) => ctx.db.query("auditLogs").collect());
    expect(log.map((l) => l.action)).toEqual(["discount.created", "discount.updated", "discount.disabled", "discount.enabled", "discount.deleted"]);
  });

  test("the amount charged is the discounted one; a payment already started keeps its amount when the discount ends", async () => {
    const { admin, start } = await world();
    const id = await admin.as.mutation(api.discounts.create, base);
    const first = await start();
    expect(first.amount).toBe(79);
    await admin.as.mutation(api.discounts.remove, { id });
    expect(await start()).toMatchObject({ reference: first.reference, amount: 79 });
  });

  test("an unfinished payment at the regular price is replaced once a discount makes the plan cheaper", async () => {
    const { admin, start } = await world();
    const before = await start();
    expect(before.amount).toBe(99);
    await admin.as.mutation(api.discounts.create, base);
    const after = await start();
    expect(after.amount).toBe(79);
    expect(after.reference).not.toBe(before.reference);
    expect((await start()).reference).toBe(after.reference);
  });

  test("Telegram: Stars and bank payments use the discounted price", async () => {
    const { t, plans, admin, customer } = await world();
    await t.run(async (ctx) => {
      await ctx.db.patch(plans.vip, { starsPrice: 501 });
      await ctx.db.patch(customer.id, { adultConfirmedAt: Date.now() });
      await ctx.db.insert("telegramAccounts", { userId: customer.id, telegramUserId: "7001", locale: "en", notifications: true, linkedVia: "website", linkedAt: Date.now() });
    });
    await admin.as.mutation(api.discounts.create, base);
    const bot = (await t.query(internal.telegram.botData.membership, { telegramUserId: "7001" })).plans[0];
    expect(bot).toMatchObject({ price: 79, originalPrice: 99, starsPrice: 401, originalStarsPrice: 501 });
    expect(await t.mutation(internal.telegramPayments.prepareForBot, { telegramUserId: "7001", planId: plans.vip })).toMatchObject({ amount: 401 });
    expect(await t.mutation(internal.telegram.botData.startManualPayment, { telegramUserId: "7001", planId: plans.vip })).toMatchObject({ amount: 79 });
  });

  test("runs only between its start and end", async () => {
    const { admin, shown } = await world();
    const now = Date.now();
    await admin.as.mutation(api.discounts.create, { ...base, startsAt: now + HOUR, endsAt: now + 2 * HOUR });
    expect((await shown()).vip).toBe(99);
    vi.useFakeTimers({ now: now + HOUR, toFake: ["Date"] });
    expect((await shown()).vip).toBe(79);
    vi.setSystemTime(now + 2 * HOUR);
    expect((await shown()).vip).toBe(99);
  });

  test("discounts don't add up: the largest that covers the plan applies", async () => {
    const { admin, shown } = await world();
    await admin.as.mutation(api.discounts.create, { ...base, percent: 10 });
    await admin.as.mutation(api.discounts.create, { ...base, percent: 30, tiers: ["VVIP"] });
    expect(await shown()).toEqual({ vip: 89, vvip: 139, "super-vvip": 314 });
  });

  test("staff still see and edit the regular price", async () => {
    const { plans, admin } = await world();
    await admin.as.mutation(api.discounts.create, base);
    const vip = (await admin.as.query(api.plans.listAll, {})).find((p) => p._id === plans.vip);
    expect(vip).toMatchObject({ price: 99, salePrice: 79 });
  });

  test("refuses invalid input, other settings rows and people without permission", async () => {
    const { t, admin, customer } = await world();
    const now = Date.now();
    const bad = [{ percent: 0 }, { percent: 91 }, { percent: 12.5 }, { title: " " }, { startsAt: now + 2 * HOUR, endsAt: now + HOUR }, { endsAt: now - HOUR }];
    for (const over of bad) await expect(admin.as.mutation(api.discounts.create, { ...base, ...over })).rejects.toThrow();

    const other = await t.run((ctx) => ctx.db.insert("settings", { key: "supportEmail", value: "a@b.c", updatedAt: now }));
    await expect(admin.as.mutation(api.discounts.remove, { id: other })).rejects.toThrow(/not found/);
    await expect(admin.as.mutation(api.discounts.update, { id: other, ...base })).rejects.toThrow(/not found/);

    const moderator = await createUser(t, { email: "m@test.local", role: "moderator" });
    for (const who of [customer.as, moderator.as, t]) {
      await expect(who.mutation(api.discounts.create, base)).rejects.toThrow();
      await expect(who.query(api.discounts.list, {})).rejects.toThrow();
    }
  });
});
