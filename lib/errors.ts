import { ConvexError } from "convex/values";

/** User-safe message and code from a Convex error. */
export function parseError(err: unknown): { code: string | null; message: string } {
  if (err instanceof ConvexError) {
    const data = err.data as unknown;
    if (typeof data === "string") return { code: null, message: data };
    if (data && typeof data === "object") {
      const d = data as { code?: string; message?: string };
      return { code: d.code ?? null, message: d.message ?? "Something went wrong." };
    }
  }
  const msg = err instanceof Error ? err.message : "";
  if (/InvalidSecret|InvalidAccountId|Invalid credentials/i.test(msg)) return { code: "AUTH", message: "Incorrect email or password." };
  if (/already exists/i.test(msg)) return { code: "AUTH", message: "An account with this email already exists." };
  if (/Could not verify code|Invalid code/i.test(msg)) return { code: "AUTH", message: "That code is invalid or has expired." };
  if (/TooManyFailedAttempts|rate/i.test(msg)) return { code: "RATE", message: "Too many attempts. Please wait a moment and try again." };
  return { code: null, message: "Something went wrong. Please try again." };
}

export function errorMessage(err: unknown) {
  return parseError(err).message;
}
