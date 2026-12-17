import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { createUser, insertProfile, seedPlans, setup, storeTestImage, subscribe } from "./testHelpers.test-utils";

// Account closure is covered at the bottom of this file.

const profileInput = {
  displayName: "Liya",
  dateOfBirth: "1998-02-02",
  gender: "Woman",
  city: "Addis Ababa",
  approximateLocation: "Bole",
  bio: "Hello",
  interests: ["Music"],
  languages: ["Amharic"],
  datingIntentions: ["Friendship"],
  phone: "+251911223344",
  whatsapp: "+251911223344",
  alternativeContact: "",
  consentStatus: "granted" as const,
  consentSource: "Signed form #12",
  consentDate: "2026-01-10",
  consentNotes: "",
  photoConsent: true,
  ageVerified: true,
  ageVerificationMethod: "National ID",
  category: "VIP" as const,
  photos: [],
};

describe("role-based access control", () => {
  test("customers cannot call admin functions directly", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const profileId = await insertProfile(t, admin.id);
    const file = await storeTestImage(t);
    await subscribe(t, customer.as, plans.vip);
    const subscriptionId = (await t.run((ctx) => ctx.db.query("subscriptions").first()))!._id;
    const forbidden = [
      () => customer.as.mutation(api.adminProfiles.create, profileInput),
      () => customer.as.mutation(api.adminProfiles.setPublication, { id: profileId, status: "hidden" }),
      () => customer.as.mutation(api.adminProfiles.setVerification, { id: profileId, status: "verified" }),
      () => customer.as.mutation(api.adminProfiles.updateContact, { id: profileId, phone: "+251900000000" }),
      () => customer.as.mutation(api.adminProfiles.generateUploadUrl, {}),
      () => customer.as.query(api.adminProfiles.get, { id: profileId }),
      () => customer.as.query(api.adminProfiles.list, {}),
      () => customer.as.mutation(api.adminProfiles.addPhotos, { id: profileId, photos: [] }),
      () => customer.as.mutation(api.adminProfiles.requestReprocess, { id: profileId, storageId: file, mode: "whole" }),
      () => customer.as.mutation(api.adminProfiles.reprocessAll, {}),
      () => customer.as.query(api.adminProfiles.processingSummary, {}),
      () => customer.as.mutation(api.plans.setActive, { id: plans.vip, isActive: false }),
      () => customer.as.query(api.payments.adminList, {}),
      () => customer.as.query(api.admin.dashboard, {}),
      () => customer.as.query(api.admin.customers, {}),
      () => customer.as.query(api.admin.credits, {}),
      () => customer.as.query(api.admin.auditLogs, {}),
      () => customer.as.mutation(api.admin.setRoleByEmail, { email: "c@test.local", role: "super_admin" }),
      () => customer.as.mutation(api.adminProfiles.setFeatured, { id: profileId, featured: true }),
      () => customer.as.mutation(api.adminProfiles.setPlacement, { id: profileId, placement: "top" }),
      () => customer.as.mutation(api.plans.update, {
        id: plans.vip, name: "VIP", code: "vip", price: 1, currency: "ETB", billingInterval: "month", tier: "VIP",
        contactAllowance: 999, features: [], advancedFilters: true, prioritySupport: true, isPopular: true, isActive: true, displayOrder: 1,
      }),
      () => customer.as.query(api.subscriptions.adminList, {}),
      () => customer.as.mutation(api.subscriptions.adminExtend, { subscriptionId, days: 30, reason: "free month" }),
      () => customer.as.mutation(api.subscriptions.adminCancel, { subscriptionId, reason: "testing" }),
      () => customer.as.query(api.unlocks.adminList, {}),
    ];
    for (const call of forbidden) await expect(call()).rejects.toThrow(/permission|sign in/i);
    // Nothing changed: the customer's subscription is still the one they paid for.
    const sub = (await t.run((ctx) => ctx.db.get(subscriptionId)))!;
    expect(sub.status).toBe("active");
  });

  test("only admins can create or publish profiles; customers and moderators cannot", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const mod = await createUser(t, { email: "mod@test.local", role: "moderator" });
    const customer = await createUser(t, { email: "c@test.local" });
    await expect(customer.as.mutation(api.adminProfiles.create, profileInput)).rejects.toThrow(/permission/i);
    await expect(mod.as.mutation(api.adminProfiles.create, profileInput)).rejects.toThrow(/permission/i);
    const draft = await insertProfile(t, admin.id, { status: "draft" });
    await expect(customer.as.mutation(api.adminProfiles.setPublication, { id: draft, status: "published" })).rejects.toThrow(/permission/i);
    await expect(mod.as.mutation(api.adminProfiles.setPublication, { id: draft, status: "published" })).rejects.toThrow(/permission/i);
    expect((await t.run((ctx) => ctx.db.query("profiles").collect())).map((p) => p.publicationStatus)).toEqual(["draft"]);
    const { published } = await admin.as.mutation(api.adminProfiles.create, profileInput);
    expect(published).toBe(true);
  });

  test("unauthenticated callers cannot call admin functions", async () => {
    const t = setup();
    await expect(t.mutation(api.adminProfiles.create, profileInput)).rejects.toThrow(/sign in/i);
    await expect(t.query(api.admin.dashboard, {})).rejects.toThrow(/sign in/i);
  });

  test("moderators can verify but cannot edit profiles, read contacts, or manage plans", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const mod = await createUser(t, { email: "mod@test.local", role: "moderator" });
    const profileId = await insertProfile(t, admin.id);
    await mod.as.mutation(api.adminProfiles.setVerification, { id: profileId, status: "verified", notes: "ID checked" });
    const detail = await mod.as.query(api.adminProfiles.get, { id: profileId });
    expect(detail?.contact).toBeNull(); // no phone numbers for moderators
    expect(detail?.consent?.consentStatus).toBe("granted");
    await expect(mod.as.mutation(api.adminProfiles.setPublication, { id: profileId, status: "hidden" })).rejects.toThrow(/permission/);
    await expect(mod.as.mutation(api.adminProfiles.setPlacement, { id: profileId, placement: "top" })).rejects.toThrow(/permission/);
    expect((await t.run((ctx) => ctx.db.get(profileId)))?.listRank).toBe(0);
    await expect(mod.as.mutation(api.plans.setActive, { id: plans.vip, isActive: false })).rejects.toThrow(/permission/);
    // Moderators can't re-make customer photos or see originals.
    await expect(mod.as.mutation(api.adminProfiles.reprocessAll, {})).rejects.toThrow(/permission/);
    expect(detail?.permissions.canViewOriginals).toBe(false);
  });

  test("admins cannot manage plans or staff; super admins can", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const sa = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    await expect(admin.as.mutation(api.plans.setActive, { id: plans.vip, isActive: false })).rejects.toThrow(/permission/);
    await expect(admin.as.mutation(api.admin.setRoleByEmail, { email: "admin@test.local", role: "super_admin" })).rejects.toThrow(/permission/);
    await sa.as.mutation(api.admin.setRoleByEmail, { email: "admin@test.local", role: "moderator" });
    const staff = await sa.as.query(api.admin.staff, {});
    expect(staff.find((s) => s.email === "admin@test.local")?.role).toBe("moderator");
  });

  test("super admins cannot change their own role, and demoted admins lose access", async () => {
    const t = setup();
    const sa = await createUser(t, { email: "sa@test.local", role: "super_admin" });
    const sa2 = await createUser(t, { email: "sa2@test.local", role: "super_admin" });
    await expect(sa.as.mutation(api.admin.setRoleByEmail, { email: "sa@test.local", role: "admin" })).rejects.toThrow(/own role/);
    await sa.as.mutation(api.admin.setRoleByEmail, { email: "sa2@test.local", role: "admin" });
    await expect(sa2.as.mutation(api.admin.setRoleByEmail, { email: "sa@test.local", role: "admin" })).rejects.toThrow(/permission/);
  });
});

describe("profile management rules", () => {
  test("creating a profile with documented consent publishes it immediately, without verification", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const member = await createUser(t, { email: "vip@test.local" });
    await subscribe(t, member.as, plans.vip);
    const { id, published, blockers } = await admin.as.mutation(api.adminProfiles.create, profileInput); // category: VIP
    expect(published).toBe(true);
    expect(blockers).toEqual([]);
    const pub = await member.as.query(api.profiles.get, { id });
    expect(pub?.displayName).toBe("Liya");
    const page = await member.as.query(api.profiles.discover, { paginationOpts: { numItems: 10, cursor: null } });
    expect(page.page.map((p) => p._id)).toContain(id);
    // Not a free sample, so visitors without a plan can't see it.
    expect(await t.query(api.profiles.get, { id })).toBeNull();
    const history = await admin.as.query(api.adminProfiles.history, { id });
    expect(history.map((h) => h.action)).toEqual(expect.arrayContaining(["profile.created", "profile.publication_changed"]));
  });

  test("profiles of minors cannot be created", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const now = new Date();
    const dob = `${now.getUTCFullYear() - 20}-01-01`; // 20 years old: under the 21+ minimum
    await expect(admin.as.mutation(api.adminProfiles.create, { ...profileInput, dateOfBirth: dob })).rejects.toThrow(/21/);
  });

  test("publishing requires documented consent", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const { id, published, blockers } = await admin.as.mutation(api.adminProfiles.create, {
      ...profileInput,
      consentStatus: "pending",
      consentSource: "",
      consentDate: "",
    });
    // Without consent the new profile stays a draft and is not public.
    expect(published).toBe(false);
    expect(blockers.join(" ")).toMatch(/consent/i);
    expect(await t.query(api.profiles.get, { id })).toBeNull();
    await expect(admin.as.mutation(api.adminProfiles.setPublication, { id, status: "published" })).rejects.toThrow(/consent/i);
    // "granted" without documentation is rejected outright.
    await expect(
      admin.as.mutation(api.adminProfiles.updateConsent, { id, consentStatus: "granted", consentSource: "", consentDate: "", photoConsent: true }),
    ).rejects.toThrow(/documented/);
  });

  test("publishing requires the subject's age to be verified", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const { id, published, blockers } = await admin.as.mutation(api.adminProfiles.create, { ...profileInput, ageVerified: false });
    expect(published).toBe(false);
    expect(blockers.join(" ")).toMatch(/age/i);
    await expect(admin.as.mutation(api.adminProfiles.setPublication, { id, status: "published" })).rejects.toThrow(/age/i);
    const { consentStatus, consentSource, consentDate, photoConsent } = profileInput;
    await admin.as.mutation(api.adminProfiles.updateConsent, { id, consentStatus, consentSource, consentDate, photoConsent, ageVerified: true, ageVerificationMethod: "Passport" });
    await admin.as.mutation(api.adminProfiles.setPublication, { id, status: "published" });
    const detail = await admin.as.query(api.adminProfiles.get, { id });
    expect(detail?.profile.publicationStatus).toBe("published");
    expect(detail?.consent?.ageVerificationMethod).toBe("Passport");
  });

  test("deletion requires archiving first and erases contact details", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const { id } = await admin.as.mutation(api.adminProfiles.create, profileInput);
    await expect(admin.as.mutation(api.adminProfiles.remove, { id, confirmName: "Liya" })).rejects.toThrow(/Archive/);
    await admin.as.mutation(api.adminProfiles.setPublication, { id, status: "archived" });
    await admin.as.mutation(api.adminProfiles.remove, { id, confirmName: "Liya" });
    expect(await t.run((ctx) => ctx.db.query("privateContacts").collect())).toHaveLength(0);
  });
});

describe("private contact protection", () => {
  test("public queries never include contact or consent fields", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    // A free sample, so the anonymous queries below actually return it.
    const id = await insertProfile(t, admin.id, { phone: "+251987654321", featured: true });
    const results = [
      await t.query(api.profiles.get, { id }),
      await t.query(api.profiles.featured, {}),
      await t.query(api.profiles.discover, { paginationOpts: { numItems: 10, cursor: null } }),
      await t.query(api.profiles.discover, { paginationOpts: { numItems: 10, cursor: null }, search: "test" }),
      await t.query(api.unlocks.statusForProfile, { profileId: id }),
    ];
    const json = JSON.stringify(results);
    expect(json).not.toContain("+251987654321");
    expect(json).not.toContain("+251911000111");
    expect(json).not.toMatch(/phone|whatsapp|consentSource|dateOfBirth/);
  });

  test("signed-in customer without unlock sees no contact", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local" });
    const id = await insertProfile(t, admin.id);
    const s = await customer.as.query(api.unlocks.statusForProfile, { profileId: id });
    expect(s && s.signedIn && s.contact).toBeNull();
  });

  test("audit logs never contain contact numbers", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const { id } = await admin.as.mutation(api.adminProfiles.create, profileInput);
    await admin.as.mutation(api.adminProfiles.updateContact, { id, phone: "+251955555555", whatsapp: "+251955555555" });
    const logs = await t.run((ctx) => ctx.db.query("auditLogs").collect());
    const json = JSON.stringify(logs);
    expect(json).not.toContain("+251955555555");
    expect(json).not.toContain("+251911223344");
  });

  test("minors are never shown even if a record slipped into the published state", async () => {
    const t = setup();
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const now = new Date();
    const id = await insertProfile(t, admin.id, { dob: `${now.getUTCFullYear() - 16}-01-01` });
    expect(await t.query(api.profiles.get, { id })).toBeNull();
    const page = await t.query(api.profiles.discover, { paginationOpts: { numItems: 10, cursor: null } });
    expect(page.page).toHaveLength(0);
  });

  test("advanced filters require a plan that includes them", async () => {
    const t = setup();
    const customer = await createUser(t, { email: "c@test.local" });
    await expect(
      customer.as.query(api.profiles.discover, { paginationOpts: { numItems: 10, cursor: null }, interests: ["Music"] }),
    ).rejects.toThrow(/Advanced filters/);
  });
});

describe("account deletion", () => {
  test("closing an account cancels the membership, signs the user out of everything and erases identifiers", async () => {
    const t = setup();
    const plans = await seedPlans(t);
    const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
    const customer = await createUser(t, { email: "c@test.local", name: "Customer" });
    const profileId = await insertProfile(t, admin.id);
    await subscribe(t, customer.as, plans.vip);
    await customer.as.mutation(api.favorites.toggle, { profileId });

    await customer.as.mutation(api.users.closeMyAccount, { confirm: "CLOSE" });

    const user = await t.run((ctx) => ctx.db.get(customer.id));
    expect(user?.status).toBe("closed");
    expect([user?.email, user?.name, user?.phone]).toEqual([undefined, undefined, undefined]);
    const subs = await t.run((ctx) => ctx.db.query("subscriptions").collect());
    expect(subs.map((s) => s.status)).toEqual(["cancelled"]);
    expect(await t.run((ctx) => ctx.db.query("favorites").collect())).toHaveLength(0);
    // A closed account can't act any more.
    await expect(customer.as.mutation(api.unlocks.unlock, { profileId })).rejects.toThrow(/closed|sign in/i);
  });
});
