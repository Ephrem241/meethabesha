import { ConvexError } from "convex/values";
import { containsContactDetails } from "../inquiries";

/**
 * Free text in meeting requests: the subscriber's introduction and venue
 * suggestion, the owner's note, and admin reasons. Contact details (phone
 * numbers, emails, messenger handles or links) are refused, so meeting
 * requests can never be used to get around the paid contact-unlock system.
 */

export const TEXT_LIMITS = { message: 500, venue: 120, ownerNote: 300, reason: 300 } as const;
export type TextField = keyof typeof TEXT_LIMITS;

const LABEL: Record<TextField, string> = {
  message: "Your message",
  venue: "The venue suggestion",
  ownerNote: "The note",
  reason: "The reason",
};

/** Trimmed text (undefined when empty). Throws TEXT_TOO_LONG or CONTACT_DETAILS_NOT_ALLOWED. */
export function cleanText(raw: string | undefined, field: TextField, opts: { allowContacts?: boolean } = {}): string | undefined {
  // Normalise newlines and drop control characters other than newline and tab.
  const text = (raw ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) return undefined;
  const max = TEXT_LIMITS[field];
  if (text.length > max) {
    throw new ConvexError({ code: "TEXT_TOO_LONG", field, message: `${LABEL[field]} can be at most ${max} characters.` });
  }
  if (!opts.allowContacts && containsContactDetails(text)) {
    throw new ConvexError({
      code: "CONTACT_DETAILS_NOT_ALLOWED",
      field,
      message: "Please don't include phone numbers, email addresses, social media handles or messaging links. Suggest a public place or a video meeting instead.",
    });
  }
  return text;
}

/** First name only, for the owner's view of who is asking. Never the full name, email or phone. */
export function firstNameOf(name: string | undefined | null) {
  const first = (name ?? "").normalize("NFKC").trim().split(/\s+/)[0] ?? "";
  // Drop anything that looks like contact details or is implausibly long.
  if (!first || first.length > 30 || containsContactDetails(first) || /[@\d]/.test(first)) return null;
  return first;
}
