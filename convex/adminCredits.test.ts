import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { creditLevel } from "./lib/subscriptions";
import { createUser, expireSubscriptions, insertProfile, seedPlans, setup, subscribe } from "./testHelpers.test-utils";

describe("admin credit balances", () => {
  test("credit levels", () => {
    expect(creditLevel(0, 0)).toBe("out");
    expect(creditLevel(0, 3)).toBe("out");
    expect(creditLevel(1, 3)).toBe("low");
    expect(creditLevel(2, 3)).toBe("ok");
    expect(creditLevel(2, 10)).toBe("low");
    expect(creditLevel(3, 10)).toBe("ok");
    expect(creditLevel(6, 30)).toBe("low");
    expect(creditLevel(7, 30)).toBe("ok");
  });

  test("lists each current member's balance, fewest left first, and follows unlocks and adjustments", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const big = await createUser(t, { email: "big@test.local", name: "Big" });
    const small = await createUser(t, { email: "small@test.local", name: "Small" });
    await createUser(t, { email: "none@test.local" }); // no membership, so no credits
    await t.run((ctx) => ctx.db.patch(small.id, { email: undefined, username: "small_one" }));
    await subscribe(t, big.as, plans.vvip);
    await subscribe(t, small.as, plans.vip);
    for (let i = 0; i < 2; i++) {
      await small.as.mutation(api.unlocks.unlock, { profileId: await insertProfile(t, admin.id, { name: `P${i}` }) });
    }

    const { members, ended, truncated } = await admin.as.query(api.admin.credits, {});
    expect(truncated).toBe(false);
    expect(ended).toEqual([]);
    expect(members.map((m) => [m.customerName, m.customerEmail, m.usedCredits, m.remainingCredits, m.totalCredits, m.level])).toEqual([
      ["Small", "@small_one", 2, 1, 3, "low"],
      ["Big", "big@test.local", 0, 10, 10, "ok"],
    ]);

    await admin.as.mutation(api.admin.adjustCredits, { creditId: members[0].creditId!, delta: -1, reason: "Test correction" });
    const after = await admin.as.query(api.admin.credits, {});
    expect(after.members[0]).toMatchObject({ customerName: "Small", remainingCredits: 0, level: "out" });
    expect(after.adjustments[0]).toMatchObject({ customerEmail: "@small_one", delta: -1 });
  });

  test("expired and replaced periods move to the ended list", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const upgraded = await createUser(t, { email: "up@test.local" });
    const lapsed = await createUser(t, { email: "lapsed@test.local" });
    await subscribe(t, upgraded.as, plans.vip);
    await subscribe(t, upgraded.as, plans.vvip);
    await subscribe(t, lapsed.as, plans.vip);
    await expireSubscriptions(t, lapsed.id); // past its end date, before the cron runs

    const { members, ended } = await admin.as.query(api.admin.credits, {});
    expect(members.map((m) => [m.customerEmail, m.planName])).toEqual([["up@test.local", "VVIP"]]);
    expect(ended.map((m) => [m.customerEmail, m.subscriptionStatus]).sort()).toEqual([
      ["lapsed@test.local", "expired"],
      ["up@test.local", "replaced"],
    ]);
  });

  test("moderators cannot see balances", async () => {
    const t = setup();
    const mod = await createUser(t, { email: "mod@test.local", role: "moderator" });
    await expect(mod.as.query(api.admin.credits, {})).rejects.toThrow(/permission/i);
  });
});
