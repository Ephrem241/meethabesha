import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { ageFromDob, MIN_AGE } from "./lib/dates";
import { addPhotoPair, createUser, fetchImage, insertProfile, seedPlans, setup, subscribe } from "./testHelpers.test-utils";

/** A date of birth that makes someone exactly `age` today (birthday already passed: Jan 1). */
function dobForAge(age: number) {
  const y = new Date().getUTCFullYear() - age;
  return `${y}-01-01`;
}

describe("minimum age 21", () => {
  test("the minimum is 21", () => {
    expect(MIN_AGE).toBe(21);
    expect(ageFromDob(dobForAge(20))).toBe(20);
  });

  test("profiles of 20-year-olds are hidden everywhere; 21-year-olds are visible", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const young = await insertProfile(t, admin.id, { name: "Young", dob: dobForAge(20), category: "VIP" });
    const ok = await insertProfile(t, admin.id, { name: "Old enough", dob: dobForAge(21), category: "VIP" });
    const { blurred } = await addPhotoPair(t, ok);
    const youngPhoto = await addPhotoPair(t, young);

    const member = await createUser(t, { email: "m@test.local" });
    await subscribe(t, member.as, plans.superVvip);

    const page = await member.as.query(api.profiles.discover, { paginationOpts: { numItems: 20, cursor: null } });
    const ids = page.page.map((p) => p._id);
    expect(ids).toContain(ok);
    expect(ids).not.toContain(young);
    expect(await member.as.query(api.profiles.get, { id: young })).toBeNull();
    expect((await member.as.query(api.profiles.get, { id: ok }))?.age).toBe(21);
    expect((await member.as.query(api.profiles.related, { id: ok })).map((p) => p._id)).not.toContain(young);
    expect(await member.as.query(api.profiles.related, { id: young })).toEqual([]);

    // Photo URLs: the 21-year-old's preview serves; a preview token for the 20-year-old is refused.
    const okUrl = (await member.as.query(api.profiles.get, { id: ok }))!.photoUrls[0];
    expect(okUrl).toBeTruthy();
    expect((await fetchImage(t, okUrl)).status).toBe(200);
    const { previewImageUrl } = await import("./lib/imageTokens");
    expect((await fetchImage(t, await previewImageUrl(young, youngPhoto.blurred))).status).toBe(404);
    expect(blurred).toBeTruthy();
  });

  test("the discover age filter never goes below 21", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    await insertProfile(t, admin.id, { name: "Twenty", dob: dobForAge(20) });
    const p21 = await insertProfile(t, admin.id, { name: "TwentyOne", dob: dobForAge(21) });
    const member = await createUser(t, { email: "m@test.local" });
    await subscribe(t, member.as, plans.vip);
    const page = await member.as.query(api.profiles.discover, { paginationOpts: { numItems: 20, cursor: null }, minAge: 18, maxAge: 21 });
    expect(page.page.map((p) => p._id)).toEqual([p21]);
  });
  // Creating a profile for a 20-year-old is rejected: see "profiles of minors cannot be created" in security.test.ts.
});
