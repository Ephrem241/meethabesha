/**
 * Payment provider abstraction. Add a provider by implementing
 * `PaymentProvider` and registering it in `getProvider`.
 *
 * Providers never decide whether a subscription activates: they only report
 * what the provider's own API says about a transaction. Activation happens in
 * `payments.applyVerification` after amount/currency checks.
 */
import type { ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";

export type InitializeInput = {
  reference: string;
  amount: number;
  currency: string;
  email: string;
  firstName: string;
  lastName: string;
  title: string;
  description: string;
  returnUrl: string;
  callbackUrl: string;
};

export type VerifyResult = {
  status: "success" | "failed" | "pending";
  amount?: number;
  currency?: string;
  providerReference?: string;
  message?: string;
};

export interface PaymentProvider {
  name: string;
  initialize(ctx: ActionCtx, input: InitializeInput): Promise<{ checkoutUrl: string }>;
  verify(ctx: ActionCtx, reference: string): Promise<VerifyResult>;
}

const CHAPA_API = "https://api.chapa.co/v1";

export const chapaProvider: PaymentProvider = {
  name: "chapa",
  async initialize(_ctx, input) {
    const key = process.env.CHAPA_SECRET_KEY;
    if (!key) throw new Error("CHAPA_SECRET_KEY is not configured");
    const res = await fetch(`${CHAPA_API}/transaction/initialize`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: input.amount.toFixed(2),
        currency: input.currency,
        email: input.email,
        first_name: input.firstName,
        last_name: input.lastName,
        tx_ref: input.reference,
        callback_url: input.callbackUrl,
        return_url: input.returnUrl,
        customization: { title: input.title.slice(0, 16), description: input.description.slice(0, 50) },
      }),
    });
    const body = (await res.json().catch(() => null)) as { status?: string; data?: { checkout_url?: string } } | null;
    if (!res.ok || body?.status !== "success" || !body.data?.checkout_url) {
      throw new Error(`Chapa initialize failed (HTTP ${res.status})`);
    }
    return { checkoutUrl: body.data.checkout_url };
  },
  async verify(_ctx, reference) {
    const key = process.env.CHAPA_SECRET_KEY;
    if (!key) throw new Error("CHAPA_SECRET_KEY is not configured");
    const res = await fetch(`${CHAPA_API}/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    const body = (await res.json().catch(() => null)) as {
      status?: string;
      data?: { status?: string; amount?: string | number; currency?: string; reference?: string; tx_ref?: string } | null;
    } | null;
    if (!res.ok || body?.status !== "success" || !body.data) {
      // Unknown / not-yet-paid transactions are treated as pending; stale
      // pending payments are cancelled by the cleanup cron.
      return { status: "pending", message: `Chapa verify HTTP ${res.status}` };
    }
    if (body.data.tx_ref && body.data.tx_ref !== reference) return { status: "failed", message: "Reference mismatch" };
    const s = String(body.data.status ?? "").toLowerCase();
    return {
      status: s === "success" ? "success" : s === "failed" || s === "cancelled" ? "failed" : "pending",
      amount: body.data.amount !== undefined ? Number(body.data.amount) : undefined,
      currency: body.data.currency,
      providerReference: body.data.reference,
    };
  },
};

/**
 * Test-mode provider. Simulates a hosted checkout page inside the app. Only
 * available when PAYMENT_PROVIDER=test and ALLOW_TEST_PAYMENTS=true. It moves
 * no real money and is labelled as such everywhere in the UI.
 */
export const testProvider: PaymentProvider = {
  name: "test",
  async initialize(ctx, input) {
    await ctx.runMutation(internal.payments.createTestCheckout, {
      reference: input.reference,
      amount: input.amount,
      currency: input.currency,
    });
    const site = process.env.SITE_URL ?? "http://localhost:3000";
    return { checkoutUrl: `${site}/checkout/test/${encodeURIComponent(input.reference)}` };
  },
  async verify(ctx, reference) {
    const tc = await ctx.runQuery(internal.payments.getTestCheckout, { reference });
    if (!tc) return { status: "pending" };
    return {
      status: tc.status,
      amount: tc.amount,
      currency: tc.currency,
      providerReference: `test_${reference}`,
    };
  },
};

export function getProvider(name: string): PaymentProvider {
  if (name === "chapa") return chapaProvider;
  if (name === "test") {
    if (process.env.ALLOW_TEST_PAYMENTS !== "true") throw new Error("Test payments are disabled");
    return testProvider;
  }
  throw new Error(`Unknown payment provider: ${name}`);
}

/** Constant-time HMAC-SHA256 check (hex digest). */
export async function verifyHmacSha256(secret: string, payload: string, signatureHex: string | null) {
  if (!signatureHex) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  const expected = Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
  const given = signatureHex.trim().toLowerCase();
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
