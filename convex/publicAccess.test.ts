import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { setup } from "./testHelpers.test-utils";

describe("public browsing", () => {
  test("anyone can browse seeded profiles, but contacts stay hidden from signed-out visitors", async () => {
    const t = setup();
    // Works on a fresh deployment with no users, and is safe to re-run.
    expect(await t.mutation(internal.seed.demoProfiles, {})).toMatch(/Inserted 6/);
    expect(await t.mutation(internal.seed.demoProfiles, {})).toMatch(/already exist/);

    const featured = await t.query(api.profiles.featured, {});
    expect(featured.length).toBeGreaterThanOrEqual(4);
    const page = await t.query(api.profiles.discover, { paginationOpts: { numItems: 20, cursor: null } });
    expect(page.page).toHaveLength(6);
    expect(await t.query(api.profiles.publishedCount, {})).toBe(6);

    const profile = featured[0];
    expect(JSON.stringify(profile)).not.toMatch(/\+251/); // no phone numbers in public data
    const status = await t.query(api.unlocks.statusForProfile, { profileId: profile._id });
    expect(status).toEqual({ signedIn: false, contactAvailable: true });
    await expect(t.mutation(api.unlocks.unlock, { profileId: profile._id })).rejects.toThrow(/sign in/i);
  });
});
