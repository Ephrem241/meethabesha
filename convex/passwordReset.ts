import { Email } from "@convex-dev/auth/providers/Email";
import { sendEmail } from "./lib/email";

/** Emails an 8-digit one-time code for password resets (via Resend). */
export const ResendOTPPasswordReset = Email({
  id: "resend-otp-reset",
  maxAge: 60 * 15,
  async generateVerificationToken() {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => (b % 10).toString()).join("");
  },
  async sendVerificationRequest({ identifier: email, token }) {
    const siteName = process.env.SITE_NAME ?? "Habesha Hookup";
    await sendEmail({
      to: email,
      subject: `${siteName} password reset code`,
      text: `Your password reset code is ${token}. It expires in 15 minutes. If you did not request this, you can ignore this email.`,
      html: `<p>Your ${siteName} password reset code is:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px">${token}</p><p>It expires in 15 minutes. If you did not request this, you can ignore this email.</p>`,
    });
  },
});
