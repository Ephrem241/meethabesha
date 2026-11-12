import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { getMemberAccess, type Access } from "../access";
import { requireUser } from "../permissions";
import { categoryOf, isPubliclyVisible } from "../profiles";
import { canAccessCategory, TIER_LABEL, type MembershipTier } from "../tiers";
import { getAvailabilityDoc } from "./booking";
import { meetingsConfigured } from "./tokens";

/**
 * Who may request a meeting with a profile. Server-side only; the UI just
 * mirrors these answers.
 *
 * - Signed in, with an ACTIVE subscription (checked live against its period end).
 * - The membership tier covers the profile's category (cumulative tiers, the same
 *   `canAccessCategory` rule as browsing and contact unlocks).
 * - The profile is published and 21+ (`isPubliclyVisible`), and an admin has
 *   enabled meeting requests for it.
 * - The deployment has a token secret and a response-link base URL.
 *
 * Requesting a meeting never uses contact credits and never reveals contact details.
 */

export type MeetingBlockCode = "NO_SUBSCRIPTION" | "TIER_REQUIRED" | "MEETINGS_DISABLED" | "MEETINGS_NOT_CONFIGURED";

export type MeetingEligibility =
  | { ok: true; access: Access; availability: Doc<"meetingAvailability"> }
  | { ok: false; code: MeetingBlockCode; requiredTier?: MembershipTier };

/** A profile that may be shown and booked (published, 21+), or null for anything else, including malformed ids. */
export async function loadMeetingProfile(ctx: QueryCtx, rawId: string): Promise<Doc<"profiles"> | null> {
  const id = ctx.db.normalizeId("profiles", rawId);
  const p = id ? await ctx.db.get(id) : null;
  return isPubliclyVisible(p) ? p : null;
}

export async function checkEligibility(ctx: QueryCtx, user: Doc<"users">, profile: Doc<"profiles">, opts: { ignoreConfig?: boolean } = {}): Promise<MeetingEligibility> {
  const access = await getMemberAccess(ctx, user);
  if (!access.subscription || !access.tier) return { ok: false, code: "NO_SUBSCRIPTION" };
  const category = categoryOf(profile);
  if (!canAccessCategory(access.tier, category)) return { ok: false, code: "TIER_REQUIRED", requiredTier: category };
  const availability = await getAvailabilityDoc(ctx, profile._id);
  if (!availability?.enabled) return { ok: false, code: "MEETINGS_DISABLED" };
  if (!opts.ignoreConfig && !meetingsConfigured()) return { ok: false, code: "MEETINGS_NOT_CONFIGURED" };
  return { ok: true, access, availability };
}

export function eligibilityError(e: Extract<MeetingEligibility, { ok: false }>): ConvexError<Record<string, string>> {
  switch (e.code) {
    case "NO_SUBSCRIPTION":
      return new ConvexError({ code: e.code, message: "Meeting requests are for members with an active membership." });
    case "TIER_REQUIRED":
      return new ConvexError({
        code: e.code,
        requiredTier: e.requiredTier ?? "",
        message: `A ${TIER_LABEL[e.requiredTier ?? "VIP"]} membership or higher is needed to request a meeting with this profile.`,
      });
    case "MEETINGS_DISABLED":
      return new ConvexError({ code: e.code, message: "This profile isn't accepting meeting requests right now." });
    case "MEETINGS_NOT_CONFIGURED":
      return new ConvexError({ code: e.code, message: "Meeting requests are not available yet. Please try again later." });
  }
}

export function notAvailable(): never {
  throw new ConvexError({ code: "NOT_AVAILABLE", message: "This profile is not available." });
}

/** The signed-in subscriber who may request a meeting with this profile, or throws a coded error. */
export async function requireMeetingSubscriber(ctx: QueryCtx, rawProfileId: string) {
  const user = await requireUser(ctx);
  const profile = await loadMeetingProfile(ctx, rawProfileId);
  if (!profile) notAvailable();
  const e = await checkEligibility(ctx, user, profile);
  if (!e.ok) throw eligibilityError(e);
  return { user, profile, access: e.access, availability: e.availability };
}

/**
 * Re-check, when a booking is about to be confirmed, that the subscriber is
 * still an active member whose tier covers the profile, and the profile is
 * still visible. (Meetings may since have been switched off for new requests;
 * that does not cancel requests already in progress.)
 */
export async function stillBookable(ctx: QueryCtx, subscriberId: Id<"users">, profileId: Id<"profiles">) {
  const profile = await ctx.db.get(profileId);
  if (!isPubliclyVisible(profile)) return { ok: false as const, reason: "profile_unavailable" };
  const user = await ctx.db.get(subscriberId);
  if (!user || (user.status ?? "active") !== "active") return { ok: false as const, reason: "subscriber_inactive" };
  const access = await getMemberAccess(ctx, user);
  if (!access.tier || !canAccessCategory(access.tier, categoryOf(profile))) return { ok: false as const, reason: "subscription_lapsed" };
  return { ok: true as const, profile, user };
}
