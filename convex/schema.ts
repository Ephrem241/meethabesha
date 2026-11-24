import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  billingInterval,
  chatMode,
  consentStatus,
  manualHead,
  membershipTier,
  paymentStatus,
  photoStatus,
  publicationStatus,
  channel,
  inquirySenderRole,
  inquiryStatus,
  supportTopic,
  locale,
  meetingActorType,
  meetingChannel,
  meetingNotificationStatus,
  meetingStatus,
  meetingTokenChannel,
  meetingType,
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
    // Set server-side at sign-up when the person confirms they are 21 or older.
    adultConfirmedAt: v.optional(v.number()),
    // Optional private sign-in name, stored lowercased (see convex/lib/username.ts).
    username: v.optional(v.string()),
  })
    .index("email", ["email"])
    .index("by_username", ["username"])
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
    // Admin pin in discovery: the pin time for "top" (positive), minus the pin
    // time for "bottom" (negative), 0 for none (see lib/profiles.ts placementOf).
    // Optional only for rows saved before pins existed; migrations:backfillListRank
    // sets those to 0 (unset sorts below every number, i.e. after bottom pins).
    listRank: v.optional(v.number()),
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
    // Read in descending order: pinned to top, then newest published, then pinned to bottom.
    .index("by_publication", ["publicationStatus", "listRank", "publishedAt"])
    .index("by_publication_city", ["publicationStatus", "city", "listRank", "publishedAt"])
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
    // Staff attestation that the subject's age (21+) was checked against a document.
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
    // Price in Telegram Stars (XTR) for purchases inside Telegram. Unset: not sold with Stars.
    starsPrice: v.optional(v.number()),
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
    // Legacy fields from the former hosted-checkout provider. `checkoutUrl` also
    // holds the Telegram Stars invoice link for provider "telegram_stars".
    providerReference: v.optional(v.string()),
    checkoutUrl: v.optional(v.string()),
    // Telegram Stars: the payer's Telegram user id and Telegram's charge id
    // (unique per successful payment; used for idempotency and refunds).
    telegramUserId: v.optional(v.string()),
    telegramChargeId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_reference", ["reference"])
    .index("by_user", ["userId", "createdAt"])
    .index("by_status", ["status", "createdAt"])
    .index("by_created", ["createdAt"])
    .index("by_transaction_ref", ["payerTransactionRef"])
    .index("by_telegram_charge", ["telegramChargeId"]),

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
    // Where the unlock happened, derived on the server. Unset on older rows (website).
    source: v.optional(channel),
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
    source: v.optional(channel),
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

  // Super VVIP "Ask Admin About This Profile" concierge conversations (member <-> staff only).
  // Never touches contact credits or unlocks; never reveals contact details on its own.
  profileInquiries: defineTable({
    userId: v.id("users"),
    profileId: v.id("profiles"),
    assignedAdminId: v.optional(v.id("users")),
    status: inquiryStatus,
    lastMessage: v.string(), // short preview
    lastMessageAt: v.number(),
    lastSenderRole: inquirySenderRole,
    memberUnread: v.number(), // staff messages the member has not read
    adminUnread: v.number(), // member messages staff have not read
    memberEmailedAt: v.optional(v.number()),
    resolvedAt: v.optional(v.number()),
    resolvedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId", "lastMessageAt"])
    .index("by_user_profile", ["userId", "profileId"])
    .index("by_profile", ["profileId"])
    .index("by_status", ["status", "lastMessageAt"])
    .index("by_last_message", ["lastMessageAt"])
    .index("by_assignee", ["assignedAdminId", "lastMessageAt"]),

  profileInquiryMessages: defineTable({
    conversationId: v.id("profileInquiries"),
    senderId: v.id("users"),
    senderRole: inquirySenderRole,
    messageType: v.union(v.literal("text"), v.literal("image")),
    content: v.optional(v.string()),
    // Private; only served through signed, re-authorized /inquiry-attachment URLs.
    storageId: v.optional(v.id("_storage")),
    isRead: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_conversation", ["conversationId", "createdAt"])
    .index("by_conversation_unread", ["conversationId", "senderRole", "isRead"])
    .index("by_storage", ["storageId"]),

  // General customer support: one live chat thread per user with staff
  // (the floating "Help" button). Not tied to a profile or a membership.
  supportConversations: defineTable({
    userId: v.id("users"),
    topic: supportTopic,
    assignedAdminId: v.optional(v.id("users")),
    status: inquiryStatus, // open: awaiting staff; pending: awaiting the user
    lastMessage: v.string(), // short preview
    lastMessageAt: v.number(),
    lastSenderRole: inquirySenderRole,
    memberUnread: v.number(),
    adminUnread: v.number(),
    memberEmailedAt: v.optional(v.number()),
    /** Site path the user was on when they started the chat (context for staff). */
    startedOn: v.optional(v.string()),
    resolvedAt: v.optional(v.number()),
    resolvedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId", "lastMessageAt"])
    .index("by_status", ["status", "lastMessageAt"])
    .index("by_last_message", ["lastMessageAt"]),

  supportMessages: defineTable({
    conversationId: v.id("supportConversations"),
    senderId: v.id("users"),
    senderRole: inquirySenderRole,
    content: v.string(),
    isRead: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_conversation", ["conversationId", "createdAt"])
    .index("by_conversation_unread", ["conversationId", "senderRole", "isRead"]),

  // Web Push subscriptions (one per browser/device). Used only for generic
  // "you have a reply" alerts; payloads never contain message text.
  pushSubscriptions: defineTable({
    userId: v.id("users"),
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    createdAt: v.number(),
    lastSentAt: v.optional(v.number()),
    failures: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_endpoint", ["endpoint"]),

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

  // ---------- Telegram ----------

  // A website account linked to exactly one Telegram account (and vice versa).
  // Identity is the numeric Telegram user id, never the username.
  telegramAccounts: defineTable({
    userId: v.id("users"),
    telegramUserId: v.string(),
    username: v.optional(v.string()), // display only
    firstName: v.optional(v.string()), // display only
    locale,
    notifications: v.boolean(),
    botBlocked: v.optional(v.boolean()),
    linkedVia: v.union(v.literal("website"), v.literal("miniapp")),
    linkedAt: v.number(),
    lastSeenAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_telegram", ["telegramUserId"])
    .index("by_linked", ["linkedAt"]),

  // Single-use pairing tokens created on the website. Only a SHA-256 hash is stored.
  telegramLinkTokens: defineTable({
    userId: v.id("users"),
    tokenHash: v.string(),
    expiresAt: v.number(),
    claimedByTelegramId: v.optional(v.string()),
    claimedName: v.optional(v.string()),
    claimedUsername: v.optional(v.string()),
    claimedLocale: v.optional(locale),
    claimedAt: v.optional(v.number()),
    usedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_hash", ["tokenHash"])
    .index("by_user", ["userId", "createdAt"])
    .index("by_expires", ["expiresAt"]),

  // Convex Auth sessions created by the Telegram sign-in provider, so they can be revoked on unlink.
  telegramSessions: defineTable({
    sessionId: v.id("authSessions"),
    userId: v.id("users"),
    telegramUserId: v.string(),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_session", ["sessionId"]),

  // Webhook update ids already accepted (Telegram retries deliveries).
  telegramUpdates: defineTable({
    updateId: v.number(),
    receivedAt: v.number(),
  })
    .index("by_update", ["updateId"])
    .index("by_received", ["receivedAt"]),

  // Per-chat bot state (private chats only: chat id === Telegram user id).
  telegramChatState: defineTable({
    telegramUserId: v.string(),
    locale,
    mode: chatMode,
    // Manual payment whose receipt the user is sending in chat (receipt_* modes).
    pendingReceipt: v.optional(
      v.object({ reference: v.string(), accountId: v.id("paymentAccounts"), proofStorageId: v.optional(v.id("_storage")) }),
    ),
    discover: v.optional(
      v.object({
        cursor: v.union(v.string(), v.null()),
        isDone: v.boolean(),
        queue: v.array(v.id("profiles")),
        seen: v.number(),
        city: v.optional(v.string()),
        ageBand: v.optional(v.string()),
        intention: v.optional(v.string()),
      }),
    ),
    pendingReport: v.optional(v.object({ profileId: v.id("profiles"), reason: reportReason })),
    recentProfileIds: v.array(v.id("profiles")),
    updatedAt: v.number(),
  }).index("by_telegram", ["telegramUserId"]),

  // Daily counters for bot analytics.
  telegramDailyStats: defineTable({
    day: v.string(), // YYYY-MM-DD (UTC)
    metric: v.string(),
    count: v.number(),
  })
    .index("by_day_metric", ["day", "metric"])
    .index("by_day", ["day"]),

  telegramDailyActive: defineTable({
    day: v.string(),
    telegramUserId: v.string(),
  }).index("by_day_user", ["day", "telegramUserId"]),

  // ---------- AI assistant ----------

  // Append-only transcript per user and channel (thinking and tool blocks
  // included, as the API's history check requires). Rotated, never edited.
  aiConversations: defineTable({
    userId: v.id("users"),
    channel,
    // JSON-encoded Anthropic `messages` array, replayed unchanged on the next turn.
    messages: v.string(),
    // What the chat UI shows (user text, final assistant text, presented profile ids).
    display: v.array(
      v.object({
        role: v.union(v.literal("user"), v.literal("assistant")),
        text: v.string(),
        profileIds: v.optional(v.array(v.id("profiles"))),
        at: v.number(),
      }),
    ),
    messageCount: v.number(),
    approxBytes: v.number(),
    // Profile ids returned by tools in this conversation: the only ids the assistant may present.
    seenProfileIds: v.array(v.id("profiles")),
    guidance: v.string(), // admin guidance frozen when the conversation started
    model: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user_channel", ["userId", "channel", "updatedAt"])
    .index("by_updated", ["updatedAt"]),

  // Requests the assistant declined for safety reasons (moderation queue).
  aiSafetyEvents: defineTable({
    userId: v.optional(v.id("users")),
    channel,
    category: v.string(),
    excerpt: v.string(), // at most 200 characters, phone-like numbers redacted
    status: v.union(v.literal("open"), v.literal("reviewed"), v.literal("actioned")),
    reviewedBy: v.optional(v.id("users")),
    reviewedAt: v.optional(v.number()),
    note: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_status", ["status", "createdAt"])
    .index("by_user", ["userId", "createdAt"]),

  // What a member told the assistant (or set in the Mini App) they are looking for. Used for ranking only.
  discoveryPreferences: defineTable({
    userId: v.id("users"),
    city: v.optional(v.string()),
    gender: v.optional(v.string()),
    minAge: v.optional(v.number()),
    maxAge: v.optional(v.number()),
    interests: v.array(v.string()),
    intentions: v.array(v.string()),
    languages: v.array(v.string()),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  // ---------- Meeting requests ----------
  // Consent-based meetings between members and profile owners (who have no accounts).
  // Owners respond through private, hashed, expiring links (see convex/lib/meetings/tokens.ts).
  // None of these tables ever hold a profile's private contact details.

  // Per-profile booking rules, set by admins. All times are local to `timezone` (IANA).
  meetingAvailability: defineTable({
    profileId: v.id("profiles"),
    enabled: v.boolean(),
    timezone: v.string(),
    // Weekly windows in minutes from local midnight; weekday 0 = Sunday.
    weeklyAvailability: v.array(v.object({ weekday: v.number(), startMin: v.number(), endMin: v.number() })),
    blockedDates: v.array(v.string()), // local YYYY-MM-DD
    slotDuration: v.number(), // minutes
    bufferDuration: v.number(), // minutes kept free around held meetings
    minNoticeHours: v.number(),
    maxAdvanceDays: v.number(),
    allowedTypes: v.array(meetingType),
    updatedAt: v.number(),
    updatedBy: v.optional(v.id("users")),
  })
    .index("by_profile", ["profileId"])
    .index("by_enabled", ["enabled", "updatedAt"]),

  // Verified notification channels of a profile's owner. Kept apart from `privateContacts`:
  // agreeing to meeting notifications is a separate consent from contact sharing.
  meetingOwnerChannels: defineTable({
    profileId: v.id("profiles"),
    locale, // language of owner messages and the response page
    // WhatsApp (E.164 digits with +). Messages are only sent with a recorded opt-in and no opt-out.
    whatsappNumber: v.optional(v.string()),
    whatsappOptInAt: v.optional(v.number()),
    whatsappOptInSource: v.optional(v.string()),
    whatsappOptInRecordedBy: v.optional(v.id("users")),
    whatsappOptOutAt: v.optional(v.number()),
    // Telegram private chat id, bound only through the owner setup deep link (never a username).
    telegramChatId: v.optional(v.string()),
    telegramLinkedAt: v.optional(v.number()),
    telegramBlockedAt: v.optional(v.number()),
    telegramOptOutAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_profile", ["profileId"])
    .index("by_telegram_chat", ["telegramChatId"])
    .index("by_whatsapp", ["whatsappNumber"]),

  // Single-use owner Telegram setup links (t.me/<bot>?start=mo_<token>). Only a hash is stored.
  meetingOwnerLinkTokens: defineTable({
    profileId: v.id("profiles"),
    tokenHash: v.string(),
    expiresAt: v.number(),
    usedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    createdBy: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_hash", ["tokenHash"])
    .index("by_profile", ["profileId", "createdAt"])
    .index("by_expires", ["expiresAt"]),

  meetingRequests: defineTable({
    profileId: v.id("profiles"),
    subscriberId: v.id("users"),
    // All instants are UTC milliseconds; `timezone` is the profile's IANA zone at request time.
    requestedStartAt: v.number(),
    requestedEndAt: v.number(),
    timezone: v.string(),
    meetingType,
    optionalMessage: v.optional(v.string()), // subscriber's introduction
    venueNote: v.optional(v.string()), // subscriber's suggested public venue or area
    status: meetingStatus,
    proposedStartAt: v.optional(v.number()),
    proposedEndAt: v.optional(v.number()),
    ownerNote: v.optional(v.string()), // owner's venue / video note
    confirmedStartAt: v.optional(v.number()),
    confirmedEndAt: v.optional(v.number()),
    // The interval this request blocks on the profile's calendar. Set only while the
    // status holds a slot (confirmed, or an owner proposal awaiting the subscriber).
    heldStartAt: v.optional(v.number()),
    heldEndAt: v.optional(v.number()),
    // When the system acts on the current status (expire, or complete a confirmed meeting).
    deadlineAt: v.optional(v.number()),
    ownerRespondedAt: v.optional(v.number()),
    subscriberRespondedAt: v.optional(v.number()),
    closedAt: v.optional(v.number()),
    closedReason: v.optional(v.string()),
    // No owner channel could be used: an admin must pass the link on.
    needsAdminAssist: v.boolean(),
    // An update the subscriber has not seen yet (in-app badge).
    subscriberUnread: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_subscriber", ["subscriberId", "createdAt"])
    .index("by_subscriber_profile", ["subscriberId", "profileId"])
    .index("by_subscriber_unread", ["subscriberId", "subscriberUnread"])
    .index("by_profile", ["profileId", "createdAt"])
    .index("by_profile_held", ["profileId", "heldStartAt"])
    .index("by_status", ["status", "updatedAt"])
    .index("by_status_deadline", ["status", "deadlineAt"])
    .index("by_assist", ["needsAdminAssist", "createdAt"])
    .index("by_created", ["createdAt"])
    .index("by_closed", ["closedAt"]),

  // Owner response links. Only an HMAC of the token is stored; each link belongs to one request.
  meetingResponseTokens: defineTable({
    requestId: v.id("meetingRequests"),
    tokenHash: v.string(),
    channel: meetingTokenChannel,
    // respond: may decide while the request awaits the owner; view: status only.
    purpose: v.union(v.literal("respond"), v.literal("view")),
    notificationId: v.optional(v.id("meetingNotifications")),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
    usedAt: v.optional(v.number()),
    createdBy: v.optional(v.id("users")), // admin who generated a manual link
    createdAt: v.number(),
  })
    .index("by_hash", ["tokenHash"])
    .index("by_request", ["requestId", "createdAt"])
    .index("by_expires", ["expiresAt"]),

  // One row per owner notification per channel; each is delivered and retried independently.
  meetingNotifications: defineTable({
    requestId: v.id("meetingRequests"),
    channel: meetingChannel,
    kind: v.union(v.literal("new_request"), v.literal("update")),
    event: v.optional(v.string()), // for updates: confirmed, cancelled
    destinationReference: v.string(), // masked, e.g. "+2519•••11" or "chat •••42"
    status: meetingNotificationStatus,
    attempts: v.number(),
    providerMessageId: v.optional(v.string()),
    lastError: v.optional(v.string()), // sanitized, never contains tokens or credentials
    nextRetryAt: v.optional(v.number()),
    tokenId: v.optional(v.id("meetingResponseTokens")),
    deliveredAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_request", ["requestId", "createdAt"])
    .index("by_provider_message", ["providerMessageId"])
    .index("by_status_retry", ["status", "nextRetryAt"]),

  // Every state change and sensitive action on a meeting request. Never holds tokens or contact details.
  meetingAuditLogs: defineTable({
    requestId: v.id("meetingRequests"),
    actorType: meetingActorType,
    actorId: v.optional(v.id("users")),
    action: v.string(),
    fromStatus: v.optional(meetingStatus),
    toStatus: v.optional(meetingStatus),
    timestamp: v.number(),
    safeMetadata: v.optional(v.record(v.string(), v.union(v.string(), v.number(), v.boolean(), v.null()))),
  })
    .index("by_request", ["requestId", "timestamp"])
    .index("by_timestamp", ["timestamp"]),
});
