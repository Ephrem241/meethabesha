import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import type { ActionCtx } from "./_generated/server";
import { emailConfigured, sendEmail } from "./lib/email";
import { t } from "./lib/i18n";
import { botConfigured } from "./lib/telegram/api";

/** Password-reset one-time codes: 8 digits, valid for 15 minutes. */
export const RESET_CODE_MAX_AGE_MS = 15 * 60 * 1000;

export function generateResetCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => (b % 10).toString()).join("");
}

/**
 * Sends a reset code to the account's linked Telegram chat (when the bot is
 * set up) and by email (when Resend is configured). Fails with a clear
 * message if neither reached the user.
 */
export async function sendResetCode(action: Pick<ActionCtx, "runQuery" | "runAction">, email: string, token: string) {
  const siteName = process.env.SITE_NAME ?? "Meethabesha";
  let delivered = false;

  if (botConfigured()) {
    const to = await action.runQuery(internal.telegram.notify.resetRecipient, { email });
    if (to) {
      delivered = await action.runAction(internal.telegram.notify.send, {
        telegramUserId: to.telegramUserId,
        text: t(to.locale, "reset.code", { site: siteName, code: token }),
        protect: true,
      });
    }
  }

  if (emailConfigured()) {
    try {
      await sendEmail({
        to: email,
        subject: `${siteName} password reset code`,
        text: `Your password reset code is ${token}. It expires in 15 minutes. If you did not request this, you can ignore this email.`,
        html: `<p>Your ${siteName} password reset code is:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px">${token}</p><p>It expires in 15 minutes. If you did not request this, you can ignore this email.</p>`,
      });
      delivered = true;
    } catch (e) {
      console.error("Reset email failed", e instanceof Error ? e.message : "unknown");
    }
  }

  if (!delivered) {
    throw new ConvexError(
      "We couldn't send a reset code to this account. Link your Telegram account to receive codes there, or contact support.",
    );
  }
}
