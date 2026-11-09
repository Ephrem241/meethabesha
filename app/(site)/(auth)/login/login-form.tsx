"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AuthShell, safeNext } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";

const schema = z.object({
  email: z.string().trim().min(1, "Enter your email or username"),
  password: z.string().min(1, "Enter your password"),
});

export function LoginForm({ nextParam = null }: { nextParam?: string | null }) {
  const { signIn } = useAuthActions();
  const { viewer } = useViewer();
  const router = useRouter();
  const next = safeNext(nextParam);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });

  // Once signed in (now or earlier): staff go to the admin dashboard unless a page was asked for.
  useEffect(() => {
    if (viewer) router.replace(viewer.isStaff && !nextParam ? "/admin" : next);
  }, [viewer, next, nextParam, router]);

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      await signIn("password", { email: values.email.toLowerCase(), password: values.password, flow: "signIn" });
    } catch (err) {
      setError(errorMessage(err) === "Something went wrong. Please try again." ? "Incorrect email/username or password." : errorMessage(err));
    }
  });

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to unlock contacts and manage your plan." footer={<>New here? <Link href={`/register?next=${encodeURIComponent(next)}`} className="text-gold hover:underline">Create an account</Link></>}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Email or username" htmlFor="email" error={formState.errors.email?.message}>
          <Input id="email" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} aria-invalid={!!formState.errors.email} {...register("email")} />
        </Field>
        <Field label="Password" htmlFor="password" error={formState.errors.password?.message}>
          <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!formState.errors.password} {...register("password")} />
        </Field>
        <div className="text-right">
          <Link href="/forgot-password" className="text-sm text-gold hover:underline">Forgot password?</Link>
        </div>
        {error && <p className="rounded-xl bg-error/10 p-3 text-sm text-error ring-1 ring-error/30" role="alert">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={formState.isSubmitting}>Sign in</Button>
      </form>
    </AuthShell>
  );
}
