import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { addPhotoPair, createUser, insertProfile, setup } from "./testHelpers.test-utils";

const HOUR = 3600_000;

async function world() {
  const t = setup();
  const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
  const now = Date.now();
  const ids = [];
  for (let i = 0; i < 8; i++) {
    const id = await insertProfile(t, admin.id, { name: `P${i}`, publishedAt: now - (8 - i) * HOUR, featured: i === 0 });
    await addPhotoPair(t, id);
    ids.push(id);
  }
  return { t, admin, ids };
}

describe("home page profiles", () => {
  test("admins choose the home page profiles and their order; the rest fill automatically", async () => {
    const { t, admin, ids } = await world();
    const home = async () => (await t.query(api.profiles.homeSamples, {})).map((p) => p._id);

    // Automatic: the free sample, then the newest.
    expect(await home()).toEqual([ids[0], ids[7], ids[6], ids[5], ids[4], ids[3]]);

    await admin.as.mutation(api.adminHome.setProfiles, { ids: [ids[2], ids[1]] });
    expect(await home()).toEqual([ids[2], ids[1], ids[0], ids[7], ids[6], ids[5]]);

    // A picked profile that goes offline drops out until it is published again.
    await t.run((ctx) => ctx.db.patch(ids[2], { publicationStatus: "hidden" }));
    expect((await home())[0]).toBe(ids[1]);
    const view = await admin.as.query(api.adminHome.get, {});
    expect(view.chosen.map((p) => [p._id, p.published])).toEqual([[ids[2], false], [ids[1], true]]);

    await admin.as.mutation(api.adminHome.setProfiles, { ids: [] });
    expect(await home()).toEqual([ids[0], ids[7], ids[6], ids[5], ids[4], ids[3]]);
  });

  test("only published profiles, at most six, no duplicates, and only staff who manage profiles", async () => {
    const { t, admin, ids } = await world();
    await expect(admin.as.mutation(api.adminHome.setProfiles, { ids: [ids[1], ids[1]] })).rejects.toThrow(/once/);
    await expect(admin.as.mutation(api.adminHome.setProfiles, { ids: ids.slice(0, 7) })).rejects.toThrow(/at most 6/);
    await t.run((ctx) => ctx.db.patch(ids[3], { publicationStatus: "draft" }));
    await expect(admin.as.mutation(api.adminHome.setProfiles, { ids: [ids[3]] })).rejects.toThrow(/not published/);

    const customer = await createUser(t, { email: "c@test.local" });
    await expect(customer.as.mutation(api.adminHome.setProfiles, { ids: [ids[1]] })).rejects.toThrow();
    await expect(customer.as.query(api.adminHome.get, {})).rejects.toThrow();
    const moderator = await createUser(t, { email: "m@test.local", role: "moderator" });
    await expect(moderator.as.mutation(api.adminHome.setProfiles, { ids: [ids[1]] })).rejects.toThrow();
  });
});
