import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  billingInterval,
  consentStatus,
  manualHead,
  membershipTier,
  paymentStatus,
  photoStatus,
  publicationStatus,
  reportReason,
  reportStatus,
  role,
  subscriptionStatus,
  userStatus,
  verificationStatus,
} from "./lib/validators";

/**
 * Data model.
 *
 * Privacy boundary: `profiles` holds ONLY public-safe information. Phone
 * numbers, WhatsApp numbers and consent records live in `privateContacts`,
 * which is never returned by any public query. Contact details are only
 * returned to a customer who has a matching `contactUnlocks` row (or to staff
 * with the `contacts.read` permission).
 */
export default defineSchema({
  ...authTables,

  // Extends the Convex Auth users table. Extra fields are optional because
  // Convex Auth creates the document before our callback assigns defaults.
  users: defineTable({
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    image: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),
    role: v.optional(role), // undefined === "customer"
    status: v.optional(userStatus), // undefined === "active"
    closedAt: v.optional(v.number()),
    suspendedReason: v.optional(v.string()),
    // Set server-side at sign-up when the person confirms they are 18 or older.
    adultConfirmedAt: v.optional(v.number()),
  })
    .index("email", ["email"])
    .index("phone", ["phone"])
    .index("by_role", ["role"]),

  profiles: defineTable({
    displayName: v.string(),
    // ISO date (YYYY-MM-DD). Never returned publicly; only the computed age is.
    dateOfBirth: v.string(),
    gender: v.optional(v.string()),
    city: v.string(),
    approximateLocation: v.optional(v.string()),
    bio: v.string(),
    interests: v.array(v.string()),
    languages: v.array(v.string()),
    datingIntentions: v.array(v.string()),
    photos: v.array(
      v.object({
        // Private original. Never served to customers; staff with profiles.write
        // see it through short-lived signed URLs in the admin panel.
        storageId: v.id("_storage"),
        // Face-blurred derivative: the only version customers ever receive, at
        // every membership level. Written only by the server pipeline
        // (convex/imaging/pipeline.ts). See convex/lib/photos.ts for when it is shown.
        blurredStorageId: v.optional(v.id("_storage")),
        caption: v.optional(v.string()),
        // Server face-blur state. Absent on photos blurred in the browser before
        // server processing existed; those are reprocessed automatically.
        status: v.optional(photoStatus),
        // BLUR_VERSION that produced blurredStorageId.
        blurVersion: v.optional(v.number()),
        // Number of heads blurred in the derivative (0 = whole photo blurred).
        faces: v.optional(v.number()),
        // Admin's choice for the next run: blur at these heads, or the whole photo.
        manualHeads: v.optional(v.array(manualHead)),
        wholeBlur: v.optional(v.boolean()),
        // Incremented per processing request; stale results are discarded.
        attempt: v.optional(v.number()),
        queuedAt: v.optional(v.number()),
        processedAt: v.optional(v.number()),
        // Why the photo is quarantined (needs_review / failed).
        error: v.optional(v.string()),
      }),
    ), // photos[0] is the main photo
    verificationStatus,
    verificationNotes: v.optional(v.string()),
    verifiedAt: v.optional(v.number()),
    verifiedBy: v.optional(v.id("users")),
    publicationStatus,
    publishedAt: v.optional(v.number()),
    // Free sample: shown to everyone, including visitors without a plan (max 4).
    featured: v.boolean(),
    // Admin-assigned membership category. Members see this profile when their
    // membership tier is the same or higher (see lib/tiers.ts).
    category: v.optional(membershipTier),
    // Legacy free-form plan code ("vip", "vvip", "super-vvip"). Read only as a
    // fallback for rows saved before `category` existed; cleared on save.
    tier: v.optional(v.string()),
    // Lower-cased concatenation used by the search index.
    searchText: v.string(),
    isDemo: v.optional(v.boolean()),
    createdBy: v.optional(v.id("users")), // unset for seeded demo profiles
    updatedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_publication", ["publicationStatus", "publishedAt"])
    .index("by_publication_city", ["publicationStatus", "city", "publishedAt"])
    .index("by_publication_featured", ["publicationStatus", "featured", "publishedAt"])
    .index("by_updated", ["updatedAt"])
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["publicationStatus", "city", "gender", "verificationStatus"],
    }),

  privateContacts: defineTable({
    profileId: v.id("profiles"),
    phone: v.optional(v.string()),
    whatsapp: v.optional(v.string()),
    alternativeContact: v.optional(v.string()),
    consentStatus,
    consentSource: v.optional(v.string()),
    consentDate: v.optional(v.string()), // ISO date
    consentNotes: v.optional(v.string()),
    consentReviewedBy: v.optional(v.id("users")),
    consentReviewedAt: v.optional(v.number()),
    photoConsent: v.boolean(),
    // Staff attestation that the subject's age (18+) was checked against a document.
    ageVerifiedAt: v.optional(v.number()),
    ageVerifiedBy: v.optional(v.id("users")),
    ageVerificationMethod: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_profile", ["profileId"]),

  plans: defineTable({
    name: v.string(),
    code: v.string(),
    description: v.optional(v.string()),
    price: v.number(), // major units (ETB)
    currency: v.string(),
    billingInterval,
    // The membership tier this plan sells. Exactly one plan per tier.
    tier: v.optional(membershipTier),
    contactAllowance: v.number(),
    features: v.array(v.string()),
    perks: v.object({
      advancedFilters: v.boolean(),
      prioritySupport: v.boolean(),
      // Deprecated: tiers are cumulative now. Kept so older documents validate.
      allTiers: v.optional(v.boolean()),
    }),
    isPopular: v.boolean(),
    isActive: v.boolean(),
    displayOrder: v.number(),
    updatedAt: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_active_order", ["isActive", "displayOrder"])
    .index("by_order", ["displayOrder"]),

  subscriptions: defineTable({
    userId: v.id("users"),
    planId: v.id("plans"),
    planCode: v.string(),
    planName: v.string(),
    // Membership tier snapshotted at activation.
    tier: v.optional(membershipTier),
    status: subscriptionStatus,
    startDate: v.number(),
    currentPeriodStart: v.number(),
    currentPeriodEnd: v.number(),
    renewalDate: v.number(),
    cancelledAt: v.optional(v.number()),
    cancelReason: v.optional(v.string()),
    paymentProvider: v.string(),
    lastPaymentId: v.optional(v.id("payments")),
    advancedFilters: v.boolean(),
    updatedAt: v.number(),
  })
    .index("by_user_status", ["userId", "status"])
    .index("by_user", ["userId"])
    .index("by_status_end", ["status", "currentPeriodEnd"])
    .index("by_plan_status", ["planId", "status"]),

  payments: defineTable({
    userId: v.id("users"),
    planId: v.id("plans"),
    planCode: v.string(),
    // Terms snapshotted when checkout started; later plan edits don't change them.
    planSnapshot: v.object({
      name: v.string(),
      contactAllowance: v.number(),
      billingInterval,
      advancedFilters: v.boolean(),
      tier: v.optional(membershipTier),
    }),
    subscriptionId: v.optional(v.id("subscriptions")),
    provider: v.string(), // "manual" (legacy rows: "chapa" / "test")
    reference: v.string(), // our unique payment code, shown to the payer
    amount: v.number(),
    currency: v.string(),
    status: paymentStatus,
    purpose: v.union(v.literal("new"), v.literal("renewal"), v.literal("change")),
    failureReason: v.optional(v.string()),
    verifiedAt: v.optional(v.number()),
    // Set exactly once, in the same transaction that activates the subscription.
    processedAt: v.optional(v.number()),
    refundNote: v.optional(v.string()),
    // Manual payment proof submitted by the payer.
    proofStorageId: v.optional(v.id("_storage")),
    payerTransactionRef: v.optional(v.string()), // trimmed, upper-cased
    payerName: v.optional(v.string()),
    paidTo: v.optional(v.object({ label: v.string(), accountNumber: v.string() })),
    proofSubmittedAt: v.optional(v.number()),
    // Staff review of the proof.
    reviewedBy: v.optional(v.id("users")),
    reviewedAt: v.optional(v.number()),
    reviewNote: v.optional(v.string()),
    // Legacy fields from the former hosted-checkout provider.
    providerReference: v.optional(v.string()),
    checkoutUrl: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_reference", ["reference"])
    .index("by_user", ["userId", "createdAt"])
    .index("by_status", ["status", "createdAt"])
    .index("by_created", ["createdAt"])
    .index("by_transaction_ref", ["payerTransactionRef"]),

  // Bank / mobile-money accounts customers transfer to. Managed in admin settings.
  paymentAccounts: defineTable({
    label: v.string(), // e.g. "Commercial Bank of Ethiopia", "Telebirr"
    accountName: v.string(),
    accountNumber: v.string(),
    instructions: v.optional(v.string()),
    isActive: v.boolean(),
    displayOrder: v.number(),
    updatedAt: v.number(),
  })
    .index("by_active_order", ["isActive", "displayOrder"])
    .index("by_order", ["displayOrder"]),

  contactCredits: defineTable({
    userId: v.id("users"),
    subscriptionId: v.id("subscriptions"),
    totalCredits: v.number(),
    usedCredits: v.number(),
    remainingCredits: v.number(),
    periodStart: v.number(),
    periodEnd: v.number(),
    updatedAt: v.number(),
  })
    .index("by_subscription", ["subscriptionId"])
    .index("by_user", ["userId", "periodStart"]),

  creditAdjustments: defineTable({
    creditId: v.id("contactCredits"),
    userId: v.id("users"),
    adminId: v.id("users"),
    delta: v.number(),
    reason: v.string(),
    createdAt: v.number(),
  }).index("by_user", ["userId", "createdAt"]),

  contactUnlocks: defineTable({
    userId: v.id("users"),
    profileId: v.id("profiles"),
    subscriptionId: v.id("subscriptions"),
    creditsUsed: v.number(),
    unlockedAt: v.number(),
    // Audit snapshot: the member's tier and the profile's category at unlock time.
    membershipTierAtUnlock: v.optional(membershipTier),
    categoryAtUnlock: v.optional(membershipTier),
  })
    // Uniqueness of (userId, profileId) is enforced inside the unlock mutation,
    // which runs as a serializable transaction.
    .index("by_user_profile", ["userId", "profileId"])
    .index("by_user", ["userId", "unlockedAt"])
    .index("by_profile", ["profileId"])
    .index("by_unlocked", ["unlockedAt"]),

  favorites: defineTable({
    userId: v.id("users"),
    profileId: v.id("profiles"),
    createdAt: v.number(),
  })
    .index("by_user_profile", ["userId", "profileId"])
    .index("by_user", ["userId", "createdAt"])
    .index("by_profile", ["profileId"]),

  blocks: defineTable({
    userId: v.id("users"),
    profileId: v.id("profiles"),
    createdAt: v.number(),
  })
    .index("by_user_profile", ["userId", "profileId"])
    .index("by_user", ["userId"]),

  reports: defineTable({
    reporterId: v.id("users"),
    profileId: v.id("profiles"),
    reason: reportReason,
    description: v.optional(v.string()),
    status: reportStatus,
    resolutionNote: v.optional(v.string()),
    resolvedBy: v.optional(v.id("users")),
    resolvedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_status", ["status", "createdAt"])
    .index("by_reporter", ["reporterId", "createdAt"])
    .index("by_profile", ["profileId"]),

  // Correction / removal / consent-revocation requests from profile subjects,
  // who do not have accounts.
  removalRequests: defineTable({
    requestType: v.union(
      v.literal("removal"),
      v.literal("correction"),
      v.literal("consent_revocation"),
    ),
    requesterName: v.string(),
    requesterContact: v.string(),
    profileReference: v.string(),
    profileId: v.optional(v.id("profiles")),
    details: v.string(),
    status: reportStatus,
    resolutionNote: v.optional(v.string()),
    resolvedBy: v.optional(v.id("users")),
    resolvedAt: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_status", ["status", "createdAt"]),

  auditLogs: defineTable({
    adminId: v.optional(v.id("users")), // undefined for system actions
    action: v.string(),
    targetType: v.string(),
    targetId: v.optional(v.string()),
    timestamp: v.number(),
    // Never contains contact details or payment credentials.
    metadata: v.optional(v.any()),
  })
    .index("by_timestamp", ["timestamp"])
    .index("by_target", ["targetType", "targetId", "timestamp"])
    .index("by_admin", ["adminId", "timestamp"]),

  settings: defineTable({
    key: v.string(),
    value: v.any(),
    updatedAt: v.number(),
    updatedBy: v.optional(v.id("users")),
  }).index("by_key", ["key"]),

  rateLimits: defineTable({
    key: v.string(),
    windowStart: v.number(),
    count: v.number(),
  }).index("by_key", ["key"]),
});
