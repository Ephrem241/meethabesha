"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/errors";

export default function ForgotPasswordPage() {
  const { signIn } = useAuthActions();
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("Enter a valid email.");
    setBusy(true);
    try {
      await signIn("password", { email: email.trim().toLowerCase(), flow: "reset" });
      setStep("code");
    } catch (err) {
      // Unknown email: move on as if a code was sent, so accounts are not revealed.
      if (err instanceof Error && /InvalidAccountId/.test(err.message)) setStep("code");
      else setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const reset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{8}$/.test(code)) return setError("Enter the 8-digit code we sent you.");
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) return setError("Password must be 8+ characters with a letter and a number.");
    setBusy(true);
    try {
      await signIn("password", { email: email.trim().toLowerCase(), code, newPassword: password, flow: "reset-verification" });
      toast.success("Password updated");
      router.replace("/dashboard");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title={step === "email" ? "Reset your password" : "Check for your code"}
      subtitle={step === "email" ? "We'll send a one-time code to your linked Telegram and your email." : `If an account exists for ${email}, we sent an 8-digit code by Telegram or email. It expires in 15 minutes.`}
      footer={<Link href="/login" className="text-gold hover:underline">Back to sign in</Link>}
    >
      {step === "email" ? (
        <form onSubmit={requestCode} className="space-y-4" noValidate>
          <Field label="Email" htmlFor="email">
            <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {error && <p className="text-sm text-error" role="alert">{error}</p>}
          <Button type="submit" size="lg" className="w-full" loading={busy}>Send code</Button>
          <p className="text-center text-xs text-muted">Accounts created with only a username can&apos;t reset by email. Please ask our team for help.</p>
        </form>
      ) : (
        <form onSubmit={reset} className="space-y-4" noValidate>
          <Field label="Code" htmlFor="code">
            <Input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="tracking-[0.4em]" />
          </Field>
          <Field label="New password" htmlFor="np" hint="8+ characters with a letter and a number">
            <Input id="np" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {error && <p className="text-sm text-error" role="alert">{error}</p>}
          <Button type="submit" size="lg" className="w-full" loading={busy}>Update password</Button>
          <button type="button" className="w-full text-sm text-muted hover:text-ivory" onClick={() => setStep("email")}>Use a different email</button>
        </form>
      )}
    </AuthShell>
  );
}
