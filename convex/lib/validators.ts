import { v, type Infer } from "convex/values";

export const role = v.union(
  v.literal("customer"),
  v.literal("moderator"),
  v.literal("admin"),
  v.literal("super_admin"),
);
export type Role = Infer<typeof role>;

/**
 * Membership tiers, lowest to highest. A membership opens its own category of
 * profiles and every category below it (see `lib/tiers.ts`).
 */
export const membershipTier = v.union(v.literal("VIP"), v.literal("VVIP"), v.literal("SUPER_VVIP"));

export const userStatus = v.union(
  v.literal("active"),
  v.literal("suspended"),
  v.literal("closed"),
);

export const verificationStatus = v.union(
  v.literal("unverified"),
  v.literal("pending"),
  v.literal("verified"),
  v.literal("rejected"),
);

export const publicationStatus = v.union(
  v.literal("draft"),
  v.literal("published"),
  v.literal("hidden"),
  v.literal("archived"),
);
export type PublicationStatus = Infer<typeof publicationStatus>;

export const consentStatus = v.union(
  v.literal("not_requested"),
  v.literal("pending"),
  v.literal("granted"),
  v.literal("revoked"),
);

export const billingInterval = v.union(
  v.literal("week"),
  v.literal("month"),
  v.literal("quarter"),
  v.literal("year"),
);
export type BillingInterval = Infer<typeof billingInterval>;

export const subscriptionStatus = v.union(
  v.literal("active"),
  v.literal("expired"),
  v.literal("cancelled"),
  v.literal("replaced"),
);

export const paymentStatus = v.union(
  v.literal("pending"),
  v.literal("success"),
  v.literal("failed"),
  v.literal("cancelled"),
  v.literal("refund_pending"),
  v.literal("refunded"),
);
export type PaymentStatus = Infer<typeof paymentStatus>;

export const reportReason = v.union(
  v.literal("fake_profile"),
  v.literal("wrong_information"),
  v.literal("inappropriate_content"),
  v.literal("contact_not_working"),
  v.literal("underage_concern"),
  v.literal("no_consent"),
  v.literal("scam"),
  v.literal("other"),
);

export const reportStatus = v.union(
  v.literal("open"),
  v.literal("reviewing"),
  v.literal("resolved"),
  v.literal("dismissed"),
);
