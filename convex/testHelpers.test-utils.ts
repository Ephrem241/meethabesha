/**
 * Shared helpers for backend tests. All data created here is test-only and
 * lives in convex-test's in-memory database.
 */
import { convexTest } from "convex-test";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";

export function setup() {
  process.env.SITE_URL = "http://localhost:3000";
  return convexTest(schema, modules);
}
export type T = ReturnType<typeof setup>;

export async function createUser(
  t: T,
  opts: { email: string; role?: "customer" | "moderator" | "admin" | "super_admin"; name?: string },
) {
  const id = await t.run(async (ctx) =>
    ctx.db.insert("users", { email: opts.email, name: opts.name ?? "Test User", role: opts.role ?? "customer", status: "active" }),
  );
  return { id, as: t.withIdentity({ subject: `${id}|test-session`, issuer: "test" }) };
}

export async function seedPlans(t: T) {
  await t.run(async (ctx) => {
    const now = Date.now();
    const base = { currency: "ETB", billingInterval: "month" as const, isActive: true, isPopular: false, features: [], updatedAt: now };
    await ctx.db.insert("plans", { ...base, name: "VIP", code: "vip", price: 99, contactAllowance: 3, displayOrder: 1, perks: { advancedFilters: false, prioritySupport: false } });
    await ctx.db.insert("plans", { ...base, name: "VVIP", code: "vvip", price: 199, contactAllowance: 10, displayOrder: 2, perks: { advancedFilters: true, prioritySupport: true } });
    await ctx.db.insert("plans", { ...base, name: "Super VVIP", code: "super-vvip", price: 349, contactAllowance: 30, displayOrder: 3, perks: { advancedFilters: true, prioritySupport: true, allTiers: true } });
    await ctx.db.insert("paymentAccounts", { label: "Test Bank", accountName: "Meethabesha", accountNumber: "1000123456789", isActive: true, displayOrder: 1, updatedAt: now });
  });
  const plans = await t.query(api.plans.listActive, {});
  const id = (code: string) => plans.find((p) => p.code === code)!._id;
  return { vip: id("vip"), vvip: id("vvip"), superVvip: id("super-vvip") };
}

export async function insertProfile(
  t: T,
  createdBy: Id<"users">,
  opts: {
    name?: string;
    dob?: string;
    status?: "draft" | "published" | "hidden" | "archived";
    consent?: "granted" | "pending" | "revoked" | "not_requested";
    phone?: string;
    city?: string;
    /** Free sample, visible to everyone. */
    featured?: boolean;
    /** Plan code whose members can see it; unset counts as "vip". */
    tier?: string;
  } = {},
) {
  return await t.run(async (ctx) => {
    const now = Date.now();
    const id = await ctx.db.insert("profiles", {
      displayName: opts.name ?? "Test Profile",
      dateOfBirth: opts.dob ?? "1995-05-05",
      city: opts.city ?? "Addis Ababa",
      bio: "Test bio",
      interests: ["Music"],
      languages: ["Amharic"],
      datingIntentions: ["Friendship"],
      photos: [],
      verificationStatus: "verified",
      publicationStatus: opts.status ?? "published",
      publishedAt: now,
      featured: opts.featured ?? false,
      tier: opts.tier,
      searchText: `${(opts.name ?? "Test Profile").toLowerCase()} test bio`,
      createdBy,
      createdAt: now,
      updatedAt: now,
    });
    const consent = opts.consent ?? "granted";
    await ctx.db.insert("privateContacts", {
      profileId: id,
      phone: opts.phone ?? "+251911000111",
      whatsapp: "+251911000111",
      consentStatus: consent,
      consentSource: consent === "granted" ? "Signed consent form" : undefined,
      consentDate: consent === "granted" ? "2026-01-01" : undefined,
      photoConsent: true,
      updatedAt: now,
    });
    return id;
  });
}

type As = ReturnType<T["withIdentity"]>;

/** Stores a tiny, unique file in test storage, as an upload would. */
export async function storeTestImage(t: T, type = "image/png") {
  const unique = new TextEncoder().encode(crypto.randomUUID()); // test storage URLs are content-addressed
  return await t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), unique], { type })));
}

export async function getPayment(t: T, reference: string) {
  return (await t.run((ctx) => ctx.db.query("payments").withIndex("by_reference", (q) => q.eq("reference", reference)).unique()))!;
}

/** Uploads a receipt and submits proof for a started payment. */
export async function submitTestProof(t: T, as: As, reference: string, transactionRef = `TX-${reference}`) {
  const storageId = await storeTestImage(t);
  const [account] = await t.query(api.paymentAccounts.listActive, {});
  await as.mutation(api.payments.submitProof, { reference, storageId, transactionRef, accountId: account._id });
}

const reviewers = new WeakMap<T, As>();
/** An admin who reviews payment proofs in tests (created once per test database). */
export async function reviewer(t: T) {
  let r = reviewers.get(t);
  if (!r) {
    r = (await createUser(t, { email: "reviewer@test.local", role: "admin" })).as;
    reviewers.set(t, r);
  }
  return r;
}

/** Runs the full manual payment flow: start -> submit proof -> admin approves (or rejects). */
export async function subscribe(t: T, as: As, planId: Id<"plans">, outcome: "success" | "failed" = "success") {
  const { reference } = await as.mutation(api.payments.start, { planId });
  await submitTestProof(t, as, reference);
  const { _id: paymentId } = await getPayment(t, reference);
  const admin = await reviewer(t);
  if (outcome === "success") await admin.mutation(api.payments.approve, { paymentId });
  else await admin.mutation(api.payments.reject, { paymentId, reason: "Receipt does not match" });
  const { status } = await getPayment(t, reference);
  return { reference, paymentId, status };
}
