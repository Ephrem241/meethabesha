/**
 * Compact inline-button callback data (Telegram limits it to 64 bytes).
 * Profile and plan ids are Convex ids (~32 chars), so every code fits.
 *
 * Callback data comes from the client and is untrusted: every handler
 * re-validates ids and re-checks access on the server.
 */
import { REPORT_REASONS } from "../reportReasons";

export type Callback =
  | { k: "menu" }
  | { k: "discover"; reset: boolean }
  | { k: "next" }
  | { k: "prev" }
  | { k: "view"; profileId: string }
  | { k: "fav"; profileId: string }
  | { k: "unlock"; profileId: string }
  | { k: "unlockConfirm"; profileId: string }
  | { k: "showContact"; profileId: string }
  | { k: "report"; profileId: string }
  | { k: "reportReason"; profileId: string; reason: (typeof REPORT_REASONS)[number] }
  | { k: "reportSkip" }
  | { k: "block"; profileId: string }
  | { k: "filters" }
  | { k: "filterCity"; index: number }
  | { k: "filterAge"; band: string }
  | { k: "filterIntention"; index: number }
  | { k: "filterReset" }
  | { k: "ai" }
  | { k: "aiReset" }
  | { k: "membership" }
  | { k: "payStars"; planId: string }
  | { k: "plan"; planId: string }
  | { k: "payAcct"; planId: string; accountIndex: number }
  | { k: "receipt"; reference: string; accountIndex: number }
  | { k: "unlocks" }
  | { k: "settings" }
  | { k: "language" }
  | { k: "setLocale"; locale: "en" | "am" }
  | { k: "notifications" }
  | { k: "unlink" }
  | { k: "unlinkConfirm" }
  | { k: "adult" }
  | { k: "help" }
  | { k: "link" }
  | { k: "plans" }
  | { k: "samples" }
  | { k: "how" };

export const AGE_BANDS = ["21-25", "26-35", "36-45", "46-99"] as const;

const ID = /^[a-z0-9]{10,40}$/;
/** Payment codes made by `newReference` in convex/payments.ts. */
const PAYMENT_REF = /^HH-[A-Z0-9]{6}$/;

export function encodeCallback(c: Callback): string {
  switch (c.k) {
    case "menu": return "m";
    case "discover": return c.reset ? "d:r" : "d";
    case "next": return "n";
    case "prev": return "p";
    case "view": return `v:${c.profileId}`;
    case "fav": return `f:${c.profileId}`;
    case "unlock": return `u:${c.profileId}`;
    case "unlockConfirm": return `uc:${c.profileId}`;
    case "showContact": return `sc:${c.profileId}`;
    case "report": return `r:${c.profileId}`;
    case "reportReason": return `rr:${c.profileId}:${REPORT_REASONS.indexOf(c.reason)}`;
    case "reportSkip": return "rs";
    case "block": return `b:${c.profileId}`;
    case "filters": return "fl";
    case "filterCity": return `fc:${c.index}`;
    case "filterAge": return `fa:${c.band}`;
    case "filterIntention": return `fi:${c.index}`;
    case "filterReset": return "fr";
    case "ai": return "ai";
    case "aiReset": return "air";
    case "membership": return "ms";
    case "payStars": return `ps:${c.planId}`;
    case "plan": return `pl:${c.planId}`;
    case "payAcct": return `pa:${c.planId}:${c.accountIndex}`;
    case "receipt": return `rc:${c.reference}:${c.accountIndex}`;
    case "unlocks": return "ul";
    case "settings": return "st";
    case "language": return "lg";
    case "setLocale": return `l:${c.locale}`;
    case "notifications": return "nt";
    case "unlink": return "un";
    case "unlinkConfirm": return "unc";
    case "adult": return "ad";
    case "help": return "h";
    case "link": return "lk";
    case "plans": return "pn";
    case "samples": return "sp";
    case "how": return "hw";
  }
}

export function decodeCallback(data: string | undefined): Callback | null {
  if (!data || data.length > 64) return null;
  const [head, a, b] = data.split(":");
  const id = (x: string | undefined) => (x && ID.test(x) ? x : null);
  const int = (x: string | undefined) => (x && /^\d{1,3}$/.test(x) ? Number(x) : null);
  switch (head) {
    case "m": return { k: "menu" };
    case "d": return { k: "discover", reset: a === "r" };
    case "n": return { k: "next" };
    case "p": return { k: "prev" };
    case "v": return id(a) ? { k: "view", profileId: a } : null;
    case "f": return id(a) ? { k: "fav", profileId: a } : null;
    case "u": return id(a) ? { k: "unlock", profileId: a } : null;
    case "uc": return id(a) ? { k: "unlockConfirm", profileId: a } : null;
    case "sc": return id(a) ? { k: "showContact", profileId: a } : null;
    case "r": return id(a) ? { k: "report", profileId: a } : null;
    case "rr": {
      const i = int(b);
      return id(a) && i !== null && i < REPORT_REASONS.length ? { k: "reportReason", profileId: a, reason: REPORT_REASONS[i] } : null;
    }
    case "rs": return { k: "reportSkip" };
    case "b": return id(a) ? { k: "block", profileId: a } : null;
    case "fl": return { k: "filters" };
    case "fc": { const i = int(a); return i !== null ? { k: "filterCity", index: i } : null; }
    case "fa": return (AGE_BANDS as readonly string[]).includes(a ?? "") ? { k: "filterAge", band: a } : null;
    case "fi": { const i = int(a); return i !== null ? { k: "filterIntention", index: i } : null; }
    case "fr": return { k: "filterReset" };
    case "ai": return { k: "ai" };
    case "air": return { k: "aiReset" };
    case "ms": return { k: "membership" };
    case "ps": return id(a) ? { k: "payStars", planId: a } : null;
    case "pl": return id(a) ? { k: "plan", planId: a } : null;
    case "pa": { const i = int(b); return id(a) && i !== null ? { k: "payAcct", planId: a, accountIndex: i } : null; }
    case "rc": { const i = int(b); return a && PAYMENT_REF.test(a) && i !== null ? { k: "receipt", reference: a, accountIndex: i } : null; }
    case "ul": return { k: "unlocks" };
    case "st": return { k: "settings" };
    case "lg": return { k: "language" };
    case "l": return a === "en" || a === "am" ? { k: "setLocale", locale: a } : null;
    case "nt": return { k: "notifications" };
    case "un": return { k: "unlink" };
    case "unc": return { k: "unlinkConfirm" };
    case "ad": return { k: "adult" };
    case "h": return { k: "help" };
    case "lk": return { k: "link" };
    case "pn": return { k: "plans" };
    case "sp": return { k: "samples" };
    case "hw": return { k: "how" };
    default: return null;
  }
}

export function ageBandRange(band: string | undefined): { minAge?: number; maxAge?: number } {
  if (!band) return {};
  const [min, max] = band.split("-").map(Number);
  return { minAge: min, maxAge: max };
}
