import { ConvexError } from "convex/values";
import type { MeetingActorType, MeetingStatus } from "../validators";

/**
 * Meeting request state machine. Pure and shared with the UI.
 *
 *   pending_owner_response --owner--> accepted --system--> confirmed
 *   pending_owner_response --owner--> declined
 *   pending_owner_response --owner--> alternative_proposed --system--> pending_subscriber_confirmation
 *   pending_subscriber_confirmation --subscriber--> confirmed | cancelled_by_subscriber
 *   pending_* | confirmed --subscriber--> cancelled_by_subscriber
 *   pending_* | confirmed --admin--> cancelled_by_admin
 *   pending_* --system--> expired
 *   confirmed --system|admin--> completed;  confirmed | completed --admin--> no_show
 *
 * `accepted` and `alternative_proposed` are owner decisions: they are written
 * to the meeting history, and the same transaction moves the stored status on.
 * Sending a notification never changes a status.
 */

export const MEETING_STATUSES = [
  "pending_owner_response",
  "accepted",
  "declined",
  "alternative_proposed",
  "pending_subscriber_confirmation",
  "confirmed",
  "cancelled_by_subscriber",
  "cancelled_by_admin",
  "completed",
  "expired",
  "no_show",
] as const satisfies readonly MeetingStatus[];

/** Decisions that are recorded but never stored as the current status. */
export const TRANSIENT_STATUSES: readonly MeetingStatus[] = ["accepted", "alternative_proposed"];

/** Waiting for someone to respond. */
export const AWAITING_STATUSES: readonly MeetingStatus[] = ["pending_owner_response", "pending_subscriber_confirmation"];

/** Still in progress: counts as the member's active request for a profile. */
export const OPEN_STATUSES: readonly MeetingStatus[] = ["pending_owner_response", "pending_subscriber_confirmation", "confirmed"];

/** Statuses that block an interval on the profile's calendar (see heldStartAt / heldEndAt). */
export const SLOT_HOLDING_STATUSES: readonly MeetingStatus[] = ["pending_subscriber_confirmation", "confirmed"];

export const TERMINAL_STATUSES: readonly MeetingStatus[] = [
  "declined",
  "cancelled_by_subscriber",
  "cancelled_by_admin",
  "completed",
  "expired",
  "no_show",
];

const RULES: readonly { from: readonly MeetingStatus[]; to: MeetingStatus; actors: readonly MeetingActorType[] }[] = [
  { from: ["pending_owner_response"], to: "accepted", actors: ["owner"] },
  { from: ["accepted"], to: "confirmed", actors: ["system"] },
  { from: ["pending_owner_response"], to: "declined", actors: ["owner"] },
  { from: ["pending_owner_response"], to: "alternative_proposed", actors: ["owner"] },
  { from: ["alternative_proposed"], to: "pending_subscriber_confirmation", actors: ["system"] },
  { from: ["pending_subscriber_confirmation"], to: "confirmed", actors: ["subscriber"] },
  { from: ["pending_owner_response", "pending_subscriber_confirmation", "confirmed"], to: "cancelled_by_subscriber", actors: ["subscriber"] },
  { from: ["pending_owner_response", "pending_subscriber_confirmation", "confirmed"], to: "cancelled_by_admin", actors: ["admin"] },
  { from: ["pending_owner_response", "pending_subscriber_confirmation"], to: "expired", actors: ["system"] },
  { from: ["confirmed"], to: "completed", actors: ["system", "admin"] },
  { from: ["confirmed", "completed"], to: "no_show", actors: ["admin"] },
];

export function canTransition(from: MeetingStatus, to: MeetingStatus, actor: MeetingActorType) {
  return RULES.some((r) => r.to === to && r.from.includes(from) && r.actors.includes(actor));
}

export function assertTransition(from: MeetingStatus, to: MeetingStatus, actor: MeetingActorType) {
  if (!canTransition(from, to, actor)) {
    throw new ConvexError({ code: "INVALID_TRANSITION", message: "This meeting request can no longer be changed that way." });
  }
}

export const isOpen = (s: MeetingStatus) => OPEN_STATUSES.includes(s);
export const isTerminal = (s: MeetingStatus) => TERMINAL_STATUSES.includes(s);
export const holdsSlot = (s: MeetingStatus) => SLOT_HOLDING_STATUSES.includes(s);
