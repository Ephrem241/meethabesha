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

/** Admin pin for a profile's position in discovery (stored as `profiles.listRank`). */
export const listPlacement = v.union(v.literal("none"), v.literal("top"), v.literal("bottom"));
export type ListPlacement = Infer<typeof listPlacement>;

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

/** What the bot expects the next plain message in a chat to be. */
// "ai" is a retired mode kept so existing chat rows still validate; the bot treats it as the menu.
export const chatMode = v.union(v.literal("menu"), v.literal("ai"), v.literal("report_note"), v.literal("receipt_photo"), v.literal("receipt_ref"));
export type ChatMode = Infer<typeof chatMode>;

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

/**
 * Server face-blur state of a photo:
 *  - processing:   queued or running; any earlier derivative stays live meanwhile.
 *  - ready:        a server-made derivative is live.
 *  - needs_review: no head was found; quarantined (hidden) until an admin places the blur.
 *  - failed:       the image could not be processed; quarantined until retried.
 */
export const photoStatus = v.union(v.literal("processing"), v.literal("ready"), v.literal("needs_review"), v.literal("failed"));
export type PhotoStatus = Infer<typeof photoStatus>;

/** A head placed by hand, in fractions of the image (see lib/head-region.ts ManualHead). */
export const manualHead = v.object({ x: v.number(), y: v.number(), size: v.number() });

export const reportStatus = v.union(
  v.literal("open"),
  v.literal("reviewing"),
  v.literal("resolved"),
  v.literal("dismissed"),
);

/** Where an action happened. Derived on the server, never taken from the client. */
export const channel = v.union(v.literal("web"), v.literal("telegram_bot"), v.literal("telegram_miniapp"));
export type Channel = Infer<typeof channel>;

/** Interface languages for the bot and Mini App. */
export const locale = v.union(v.literal("en"), v.literal("am"));
export type Locale = Infer<typeof locale>;

/** Profile inquiry (Super VVIP concierge) conversation state. open: awaiting staff; pending: awaiting member. */
export const inquiryStatus = v.union(v.literal("open"), v.literal("pending"), v.literal("resolved"));
export type InquiryStatus = Infer<typeof inquiryStatus>;

/** What a customer support chat is about (picked by the user when they start it). */
export const supportTopic = v.union(
  v.literal("account"),
  v.literal("payment"),
  v.literal("membership"),
  v.literal("profiles"),
  v.literal("safety"),
  v.literal("other"),
);
export type SupportTopic = Infer<typeof supportTopic>;

export const inquirySenderRole = v.union(v.literal("member"), v.literal("admin"));
export type InquirySenderRole = Infer<typeof inquirySenderRole>;

// ---------- Meeting requests ----------

/**
 * Meeting request lifecycle. `accepted` and `alternative_proposed` are owner
 * decisions recorded in the meeting history; the stored status moves on in the
 * same transaction (to `confirmed` and `pending_subscriber_confirmation`).
 * Allowed transitions live in lib/meetings/status.ts.
 */
export const meetingStatus = v.union(
  v.literal("pending_owner_response"),
  v.literal("accepted"),
  v.literal("declined"),
  v.literal("alternative_proposed"),
  v.literal("pending_subscriber_confirmation"),
  v.literal("confirmed"),
  v.literal("cancelled_by_subscriber"),
  v.literal("cancelled_by_admin"),
  v.literal("completed"),
  v.literal("expired"),
  v.literal("no_show"),
);
export type MeetingStatus = Infer<typeof meetingStatus>;

export const meetingType = v.union(v.literal("public_place"), v.literal("video"), v.literal("other"));
export type MeetingType = Infer<typeof meetingType>;

/** Owner notification channels. */
export const meetingChannel = v.union(v.literal("whatsapp"), v.literal("telegram"));
export type MeetingChannel = Infer<typeof meetingChannel>;

/** How an owner response link was delivered (manual: generated by an admin for assisted notification). */
export const meetingTokenChannel = v.union(v.literal("whatsapp"), v.literal("telegram"), v.literal("manual"));
export type MeetingTokenChannel = Infer<typeof meetingTokenChannel>;

/**
 * Owner notification delivery state. `sent` means the provider accepted the
 * message; `delivered` is only set from a provider delivery receipt (WhatsApp).
 * `skipped`: the channel was not verified, opted out, or not configured.
 */
export const meetingNotificationStatus = v.union(
  v.literal("pending"),
  v.literal("sent"),
  v.literal("delivered"),
  v.literal("failed"),
  v.literal("retry_scheduled"),
  v.literal("skipped"),
);
export type MeetingNotificationStatus = Infer<typeof meetingNotificationStatus>;

export const meetingActorType = v.union(v.literal("subscriber"), v.literal("owner"), v.literal("admin"), v.literal("system"));
export type MeetingActorType = Infer<typeof meetingActorType>;
