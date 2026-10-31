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
  process.env.PAYMENT_PROVIDER = "test";
  process.env.ALLOW_TEST_PAYMENTS = "true";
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
  });
  const plans = await t.query(api.plans.listActive, {});
  return { vip: plans.find((p) => p.code === "vip")!._id, vvip: plans.find((p) => p.code === "vvip")!._id };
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
      featured: false,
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

/** Runs the full test-mode checkout: start -> simulate provider -> server verify. */
export async function subscribe(as: ReturnType<T["withIdentity"]>, planId: Id<"plans">, outcome: "success" | "failed" = "success") {
  const { reference } = await as.action(api.payments.startCheckout, { planId });
  await as.mutation(api.payments.simulateTestPayment, { reference, outcome });
  const result = await as.action(api.payments.verifyMyPayment, { reference });
  return { reference, ...result };
}
