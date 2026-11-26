"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useConvexAuth } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AuthShell, safeNext } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/errors";

const schema = z
  .object({
    name: z.string().trim().min(1, "Enter your name").max(80),
    // Email and username are each optional, but one is needed to sign in. Checked again on the server.
    email: z.string().trim().refine((s) => s === "" || z.string().email().safeParse(s).success, "Enter a valid email"),
    username: z
      .string()
      .trim()
      .transform((s) => s.replace(/^@/, "").toLowerCase())
      .refine((s) => s === "" || /^[a-z][a-z0-9_]{2,19}$/.test(s), "3–20 letters, numbers or _, starting with a letter"),
    password: z
      .string()
      .min(8, "At least 8 characters")
      .max(128)
      .regex(/[A-Za-z]/, "Include a letter")
      .regex(/\d/, "Include a number"),
    confirm: z.string(),
    adult: z.literal(true, { errorMap: () => ({ message: "You must be 21 or older" }) }),
    terms: z.literal(true, { errorMap: () => ({ message: "Please accept the terms" }) }),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords don't match" })
  .refine((v) => v.email !== "" || v.username !== "", { path: ["username"], message: "Choose a username, or enter an email above" });

export function RegisterForm({ nextParam = null }: { nextParam?: string | null }) {
  const { signIn } = useAuthActions();
  const { isAuthenticated } = useConvexAuth();
  const router = useRouter();
  const next = safeNext(nextParam);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const e = formState.errors;

  useEffect(() => {
    if (isAuthenticated) router.replace(next);
  }, [isAuthenticated, next, router]);

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      // `adult` is re-checked on the server; accounts can't be created without it.
      await signIn("password", {
        name: v.name,
        ...(v.email ? { email: v.email.toLowerCase() } : {}),
        ...(v.username ? { username: v.username } : {}),
        password: v.password,
        flow: "signUp",
        adult: String(v.adult),
      });
      router.replace(next);
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  return (
    <AuthShell title="Create your account" subtitle="Free to join. Subscribe only when you're ready to connect." footer={<>Already a member? <Link href={`/login?next=${encodeURIComponent(next)}`} className="text-gold hover:underline">Sign in</Link></>}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Name" htmlFor="name" error={e.name?.message}>
          <Input id="name" autoComplete="name" aria-invalid={!!e.name} {...register("name")} />
        </Field>
        <Field label="Email (optional)" htmlFor="email" error={e.email?.message} hint="Needed to reset a forgotten password and to get payment updates by email.">
          <Input id="email" type="email" autoComplete="email" inputMode="email" aria-invalid={!!e.email} {...register("email")} />
        </Field>
        <Field label="Username" htmlFor="username" error={e.username?.message} hint="Required if you skip the email. Sign in with it; never shown to other members.">
          <Input id="username" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={21} aria-invalid={!!e.username} {...register("username")} />
        </Field>
        <Field label="Password" htmlFor="password" error={e.password?.message} hint="8+ characters with a letter and a number">
          <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!e.password} {...register("password")} />
        </Field>
        <Field label="Confirm password" htmlFor="confirm" error={e.confirm?.message}>
          <Input id="confirm" type="password" autoComplete="new-password" aria-invalid={!!e.confirm} {...register("confirm")} />
        </Field>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[#c82d69]" {...register("adult")} />
          <span>I confirm I am 21 years of age or older.{e.adult && <span className="block text-xs text-error">{e.adult.message}</span>}</span>
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[#c82d69]" {...register("terms")} />
          <span>
            I agree to the <Link href="/terms" className="text-gold hover:underline">Terms</Link> and <Link href="/privacy" className="text-gold hover:underline">Privacy Policy</Link>, and to treat every contact with respect.
            {e.terms && <span className="block text-xs text-error">{e.terms.message}</span>}
          </span>
        </label>
        {error && <p className="rounded-xl bg-error/10 p-3 text-sm text-error ring-1 ring-error/30" role="alert">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={formState.isSubmitting}>Create account</Button>
      </form>
    </AuthShell>
  );
}
