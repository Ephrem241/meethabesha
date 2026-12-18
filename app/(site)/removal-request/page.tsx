"use client";

import { useMutation } from "@/lib/rpc/react";
import { CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Card } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";

export default function RemovalRequestPage() {
  const submit = useMutation(api.reports.submitRemovalRequest);
  const [form, setForm] = useState({ requestType: "removal" as "removal" | "correction" | "consent_revocation", requesterName: "", requesterContact: "", profileReference: "", details: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="relative">
    <div className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_60%_100%_at_50%_0%,rgba(200,45,105,0.16),transparent_70%)]" aria-hidden />
    <div className="relative mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-20">
      <div className="text-center">
        <p className="eyebrow flex items-center justify-center gap-3">
          <span className="h-px w-8 bg-gradient-to-l from-gold to-transparent" aria-hidden />
          Your information
          <span className="h-px w-8 bg-gradient-to-r from-gold to-transparent" aria-hidden />
        </p>
        <h1 className="mt-4 font-display text-4xl leading-tight sm:text-5xl">Correct or remove a profile</h1>
        <p className="mt-4 leading-relaxed text-muted">If you&apos;re featured on a profile, you can ask us to correct it, remove it, or withdraw your consent. You don&apos;t need an account. We review every request and treat consent withdrawals as a priority.</p>
      </div>
      <Card className="relative mt-10">
        <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-gold/50 to-transparent" aria-hidden />
        {done ? (
          <div className="flex flex-col items-center py-6 text-center">
            <CheckCircle2 className="size-12 text-success" />
            <h2 className="mt-4 font-display text-2xl">Request received</h2>
            <p className="mt-2 text-sm text-muted">Our team will review it and contact you on the details you provided.</p>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              setBusy(true);
              try {
                await submit(form);
                setDone(true);
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field label="What would you like us to do?" htmlFor="rq-type">
              <Select id="rq-type" value={form.requestType} onChange={set("requestType")}>
                <option value="removal">Remove the profile</option>
                <option value="correction">Correct information</option>
                <option value="consent_revocation">Withdraw consent to share my contact details</option>
              </Select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Your name" htmlFor="rq-name"><Input id="rq-name" required maxLength={80} value={form.requesterName} onChange={set("requesterName")} /></Field>
              <Field label="Email or phone" htmlFor="rq-contact" hint="So we can confirm it's you"><Input id="rq-contact" required maxLength={120} value={form.requesterContact} onChange={set("requesterContact")} /></Field>
            </div>
            <Field label="Profile link or name" htmlFor="rq-ref" hint="Paste the profile's web address if you have it"><Input id="rq-ref" required maxLength={300} value={form.profileReference} onChange={set("profileReference")} /></Field>
            <Field label="Details" htmlFor="rq-details"><Textarea id="rq-details" required minLength={10} maxLength={2000} value={form.details} onChange={set("details")} placeholder="Tell us what needs to change" /></Field>
            {error && <p className="text-sm text-error" role="alert">{error}</p>}
            <Button type="submit" size="lg" className="w-full sm:w-auto" loading={busy}>Submit request</Button>
          </form>
        )}
      </Card>
    </div>
    </div>
  );
}
