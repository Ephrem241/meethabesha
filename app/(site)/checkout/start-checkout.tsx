"use client";

import { useMutation, useQuery } from "convex/react";
import { ArrowLeft, Landmark, Lock, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PlanCard } from "@/components/profile/plan-card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { describeAccess, tierRank } from "@/convex/lib/tiers";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { planActionLabel } from "@/lib/membership";
import { formatDate, formatMoney, intervalLabel } from "@/lib/utils";
import { CheckoutSteps } from "./checkout-steps";

/**
 * /checkout?plan=<code>: confirm the membership, then create a pending manual
 * payment and continue to /checkout/[ref] for the transfer details and
 * receipt upload. Nothing here activates a membership: only staff approval of
 * a verified payment does (server-side, in payments.approve).
 */
export function StartCheckout() {
  const params = useSearchParams();
  const code = params.get("plan");
  const plans = useQuery(api.plans.listActive, {});
  const settings = useQuery(api.settings.publicSettings, {});
  const { viewer } = useViewer();
  const start = useMutation(api.payments.start);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const plan = plans?.find((p) => p.code === code);

  useEffect(() => {
    if (plans && !plan) router.replace("/plans");
  }, [plans, plan, router]);

  if (!plans || !plan || settings === undefined) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-12">
        <Skeleton className="h-10 w-1/3" />
        <Skeleton className="h-96 w-full rounded-[1.5rem]" />
      </div>
    );
  }

  const current = viewer?.subscription;
  const change = current?.tier && plan.tier ? tierRank(plan.tier) - tierRank(current.tier) : null;

  const proceed = async () => {
    setBusy(true);
    try {
      const { reference } = await start({ planId: plan._id });
      router.push(`/checkout/${encodeURIComponent(reference)}`);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-12">
      <Link href="/plans" className="mb-6 inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm text-muted hover:bg-ivory/6 hover:text-ivory">
        <ArrowLeft className="size-4" /> All memberships
      </Link>
      <CheckoutSteps current={0} className="mx-auto mb-10 max-w-xl" />
      <div className="grid gap-8 md:grid-cols-[1fr_1.1fr] md:items-start">
        <div className="pt-3"><PlanCard plan={plan} isCurrent={change === 0} /></div>
        <div className="space-y-5">
          <div>
            <p className="eyebrow">Checkout</p>
            <h1 className="mt-2 font-display text-3xl sm:text-4xl">{planActionLabel(plan.name, plan.tier, current?.tier)}</h1>
          </div>
          <div className="space-y-2.5 rounded-2xl bg-midnight/50 p-5 text-sm ring-1 ring-gold/15">
            <Row k="Membership" v={plan.name} />
            <Row k="Profiles included" v={describeAccess(plan.tier)} />
            <Row k="Contact unlocks" v={String(plan.contactAllowance)} />
            <Row k="Duration" v={`1 ${intervalLabel(plan.billingInterval)}`} />
            <Row k="Total" v={formatMoney(plan.price, plan.currency)} strong />
          </div>
          {current && (
            <p className="rounded-2xl bg-gold/10 p-4 text-sm leading-relaxed ring-1 ring-gold/25">
              {change === 0
                ? `Renewing adds a full ${intervalLabel(plan.billingInterval)} to your current end date (${formatDate(current.currentPeriodEnd)}), with a fresh set of unlocks.`
                : change && change > 0
                  ? `Your upgrade starts as soon as the payment is confirmed and replaces your ${current.planName} period.`
                  : `Switching replaces your ${current.planName} period once the payment is confirmed. Profiles above ${plan.name} will no longer be included.`}{" "}
              {settings.creditsRollover
                ? "Unused unlocks carry over."
                : `Your ${current.remainingCredits} unused unlock${current.remainingCredits === 1 ? "" : "s"} won't carry over.`}
            </p>
          )}
          <ul className="space-y-3 text-sm text-ivory/85">
            <li className="flex gap-3"><Landmark className="mt-0.5 size-4 shrink-0 text-gold" /> Next you&apos;ll see our bank and Telebirr accounts. Transfer the exact amount and upload your receipt.</li>
            <li className="flex gap-3"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" /> Your membership activates only after our team verifies the payment.</li>
            <li className="flex gap-3"><Lock className="mt-0.5 size-4 shrink-0 text-muted" /> We never ask for card or wallet passwords.</li>
          </ul>
          {settings.paymentsOpen ? (
            <Button size="lg" className="w-full" loading={busy} onClick={proceed}>Continue to payment</Button>
          ) : (
            <Button size="lg" className="w-full" disabled>Payments open soon</Button>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted">{k}</span>
      <span className={strong ? "font-display text-lg" : "font-medium"}>{v}</span>
    </div>
  );
}
