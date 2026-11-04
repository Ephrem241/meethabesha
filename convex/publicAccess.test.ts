import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { setup } from "./testHelpers.test-utils";

describe("public browsing", () => {
  test("visitors see only the free samples, and contacts stay hidden from them", async () => {
    const t = setup();
    // Works on a fresh deployment with no users, and is safe to re-run.
    expect(await t.mutation(internal.seed.demoProfiles, {})).toMatch(/Inserted 6/);
    expect(await t.mutation(internal.seed.demoProfiles, {})).toMatch(/already exist/);

    const featured = await t.query(api.profiles.featured, {});
    expect(featured).toHaveLength(4);
    const page = await t.query(api.profiles.discover, { paginationOpts: { numItems: 20, cursor: null } });
    expect(page.page.map((p) => p._id).sort()).toEqual(featured.map((p) => p._id).sort());
    expect(page.isDone).toBe(true);
    expect(await t.query(api.profiles.publishedCount, {})).toBe(6);
    expect(await t.query(api.profiles.sitemapEntries, {})).toHaveLength(4);

    // The two non-sample demo profiles are for members only.
    const members = (await t.run((ctx) => ctx.db.query("profiles").collect())).filter((p) => !p.featured);
    expect(members).toHaveLength(2);
    for (const p of members) expect(await t.query(api.profiles.get, { id: p._id })).toBeNull();

    const profile = featured[0];
    expect(JSON.stringify(profile)).not.toMatch(/\+251/); // no phone numbers in public data
    const status = await t.query(api.unlocks.statusForProfile, { profileId: profile._id });
    expect(status).toEqual({ signedIn: false, contactAvailable: true, category: profile.category });
    await expect(t.mutation(api.unlocks.unlock, { profileId: profile._id })).rejects.toThrow(/sign in/i);
  });
});
