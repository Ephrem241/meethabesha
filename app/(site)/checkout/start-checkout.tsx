"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeft, Landmark, Lock, ShieldCheck, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PlanCard } from "@/components/profile/plan-card";
import { PlanPrice } from "@/components/profile/plan-price";
import { Button } from "@/components/ui/button";
import { Card, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { describeAccess, tierRank } from "@/convex/lib/tiers";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import { planActionLabel } from "@/lib/membership";
import { cn, formatDate, formatMoney, intervalLabel } from "@/lib/utils";
import { AccountsList, CopyBox, StepTitle } from "./[ref]/checkout-client";
import { CheckoutSteps } from "./checkout-steps";

type Plan = FunctionReturnType<typeof api.plans.listActive>[number];

/**
 * /checkout?plan=<code>: confirm the membership, then create a pending manual
 * payment and continue to /checkout/[ref] for the transfer details and
 * receipt upload. Nothing here activates a membership: only staff approval of
 * a verified payment does (server-side, in payments.approve).
 *
 * Signed-out visitors can confirm the plan and see where to pay (&step=pay),
 * but must create an account (or sign in) before uploading the receipt. They
 * come back with &paid=1, which opens the payment and goes straight to the
 * receipt upload.
 */
export function StartCheckout() {
  const params = useSearchParams();
  const code = params.get("plan");
  const guestPayStep = params.get("step") === "pay";
  const returnedAfterPaying = params.get("paid") === "1";
  const plans = useQuery(api.plans.listActive, {});
  const settings = useQuery(api.settings.publicSettings, {});
  const { viewer, isLoading } = useViewer();
  const start = useMutation(api.payments.start);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const autoStarted = useRef(false);
  const plan = plans?.find((p) => p.code === code);

  useEffect(() => {
    if (plans && !plan) router.replace("/plans");
  }, [plans, plan, router]);

  const proceed = async (): Promise<boolean> => {
    if (!plan) return false;
    setBusy(true);
    try {
      const { reference } = await start({ planId: plan._id });
      router.push(`/checkout/${encodeURIComponent(reference)}`);
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
      return false;
    }
  };

  // Back from creating an account after paying as a guest: open the payment and go to the receipt upload.
  // If that fails (error shown as a toast), fall back to the normal confirm screen.
  const [autoFailed, setAutoFailed] = useState(false);
  const autoStarting = returnedAfterPaying && !autoFailed && !!plan && !!settings?.paymentsOpen && viewer?.status === "active";
  useEffect(() => {
    if (!autoStarting || autoStarted.current) return;
    autoStarted.current = true;
    void proceed().then((ok) => !ok && setAutoFailed(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStarting]);

  if (!plans || !plan || settings === undefined || isLoading || autoStarting) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-12">
        <Skeleton className="h-10 w-1/3" />
        <Skeleton className="h-96 w-full rounded-[1.5rem]" />
      </div>
    );
  }

  if (viewer && viewer.status !== "active") {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <h1 className="font-display text-3xl">Account {viewer.status}</h1>
        <p className="mt-3 text-muted">Please contact support if you think this is a mistake.</p>
      </div>
    );
  }

  const planQuery = `plan=${encodeURIComponent(plan.code)}`;
  if (!viewer && guestPayStep && settings.paymentsOpen) return <GuestPay plan={plan} planQuery={planQuery} />;

  const current = viewer?.subscription;
  const change = current?.tier && plan.tier ? tierRank(plan.tier) - tierRank(current.tier) : null;

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-12">
      <Link href="/plans" className="mb-6 inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm text-muted hover:bg-ivory/6 hover:text-ivory">
        <ArrowLeft className="size-4" /> All memberships
      </Link>
      <CheckoutSteps current={0} className="mx-auto mb-10 max-w-xl" />
      <div className="grid gap-8 md:grid-cols-[1fr_1.1fr] md:items-start">
        <div className="pt-3">
          <PlanCard
            plan={plan}
            isCurrent={change === 0}
            summary={
              <div className="space-y-2.5 text-sm">
                <Row k="Profiles included" v={describeAccess(plan.tier)} />
                <Row k="Contact unlocks" v={String(plan.contactAllowance)} />
                <Row k="Duration" v={`1 ${intervalLabel(plan.billingInterval)}`} />
                {plan.discount && <Row k="Discount" v={`${plan.discount.title} (-${plan.discount.percent}%)`} />}
                <Row k="Total" v={<PlanPrice plan={plan} />} strong />
              </div>
            }
          />
        </div>
        <div className="space-y-5">
          <div>
            <p className="eyebrow">Checkout</p>
            <h1 className="mt-2 font-display text-3xl sm:text-4xl">{planActionLabel(plan.name, plan.tier, current?.tier)}</h1>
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
            {!viewer && <li className="flex gap-3"><UserPlus className="mt-0.5 size-4 shrink-0 text-gold" /> After paying, you&apos;ll create your account to upload the receipt.</li>}
            <li className="flex gap-3"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" /> Your membership activates only after our team verifies the payment.</li>
            <li className="flex gap-3"><Lock className="mt-0.5 size-4 shrink-0 text-muted" /> We never ask for card or wallet passwords.</li>
          </ul>
          {!settings.paymentsOpen ? (
            <Button size="lg" className="w-full" disabled>Payments open soon</Button>
          ) : viewer ? (
            <Button size="lg" className="w-full" loading={busy} onClick={proceed}>Continue to payment</Button>
          ) : (
            <Button asChild size="lg" className="w-full"><Link href={`/checkout?${planQuery}&step=pay`}>Continue to payment</Link></Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Guest payment step: where to transfer, then an account is required before the
 * receipt can be uploaded (payments are always tied to a signed-in user).
 */
function GuestPay({ plan, planQuery }: { plan: Plan; planQuery: string }) {
  const accounts = useQuery(api.paymentAccounts.listActive, {});
  const back = `/checkout?${planQuery}&paid=1`;

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 py-10 sm:py-14">
      <Link href={`/checkout?${planQuery}`} className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm text-muted hover:bg-ivory/6 hover:text-ivory">
        <ArrowLeft className="size-4" /> Back
      </Link>
      <CheckoutSteps current={1} className="mb-8" />
      <div>
        <p className="eyebrow">{plan.name} plan</p>
        <h1 className="mt-2 font-display text-3xl sm:text-4xl">Complete your payment</h1>
      </div>

      <Card>
        <StepTitle n={1} title="Transfer the exact amount" />
        <div className="mt-4">
          <CopyBox label="Amount" value={formatMoney(plan.price, plan.currency)} copyValue={String(plan.price)} />
        </div>
        <p className="mt-3 text-sm text-muted">Keep your receipt screenshot. You&apos;ll upload it in the next step.</p>
        <AccountsList accounts={accounts} />
      </Card>

      <Card>
        <StepTitle n={2} title="Create your account to upload the receipt" />
        <p className="mt-3 text-sm text-muted">Your membership is linked to your account, so you need one before sending us the receipt. It takes a minute.</p>
        <div className="mt-5 flex flex-col gap-2">
          <Button asChild size="lg" className="w-full">
            <Link href={`/register?next=${encodeURIComponent(back)}`}><UserPlus /> Create account &amp; upload receipt</Link>
          </Button>
          <Button asChild size="lg" variant="secondary" className="w-full">
            <Link href={`/login?next=${encodeURIComponent(back)}`}>I already have an account</Link>
          </Button>
        </div>
      </Card>
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted">{k}</span>
      <span className={cn("text-right", strong ? "font-display text-lg" : "font-medium")}>{v}</span>
    </div>
  );
}
