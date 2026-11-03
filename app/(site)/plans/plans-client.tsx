"use client";

import { useMutation, useQuery } from "convex/react";
import { Info, Landmark, RefreshCcw, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { PlanCard } from "@/components/profile/plan-card";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { useViewer } from "@/hooks/use-viewer";
import { errorMessage } from "@/lib/errors";
import type { PublicPlan } from "@/lib/types";
import { formatDate, formatMoney, intervalLabel } from "@/lib/utils";

export function PlansClient() {
  const plans = useQuery(api.plans.listActive, {});
  const settings = useQuery(api.settings.publicSettings, {});
  const { viewer } = useViewer();
  const router = useRouter();
  const params = useSearchParams();
  const startPayment = useMutation(api.payments.start);
  const [selected, setSelected] = useState<PublicPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const highlighted = params.get("plan");
  const current = viewer?.subscription;
  const paymentsClosed = settings?.paymentsOpen === false;
  const canOpenPayments = !!viewer?.permissions.includes("settings.manage");

  const choose = (plan: PublicPlan) => {
    if (!viewer) {
      router.push(`/login?next=${encodeURIComponent(`/plans?plan=${plan.code}`)}`);
      return;
    }
    setSelected(plan);
  };

  const pay = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const { reference } = await startPayment({ planId: selected._id });
      router.push(`/checkout/${encodeURIComponent(reference)}`);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };

  const isSamePlan = selected && current && selected.code === current.planCode;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-14">
      <PageHeader
        eyebrow="Membership"
        title="Choose your plan"
        description="Every plan is a monthly subscription. Each unlock reveals one person's shared contact details — and reopening a profile you've unlocked is always free."
        className="text-center sm:block [&>div]:mx-auto"
      />

      {paymentsClosed && (
        <div className="mx-auto mb-8 flex max-w-2xl items-start gap-3 rounded-2xl bg-ivory/6 p-4 text-sm text-ivory/85 ring-1 ring-line">
          <Info className="mt-0.5 size-4 shrink-0 text-gold" />
          {canOpenPayments ? (
            <p>
              Subscriptions are switched off because no payment account is active.{" "}
              <Link href="/admin/settings" className="font-medium text-gold underline-offset-4 hover:underline">Add a bank or Telebirr account in Settings</Link>{" "}
              to open them.
            </p>
          ) : (
            <p>Payments are not open yet. Plans are shown for reference and will open for purchase soon.</p>
          )}
        </div>
      )}

      {current && (
        <div className="mx-auto mb-10 flex max-w-2xl flex-col items-center justify-between gap-2 rounded-2xl bg-gold/10 p-4 text-sm ring-1 ring-gold/25 sm:flex-row">
          <span>You&apos;re on <strong>{current.planName}</strong> · {current.remainingCredits} of {current.totalCredits} credits left</span>
          <span className="text-muted">Ends {formatDate(current.currentPeriodEnd)}</span>
        </div>
      )}

      {plans === undefined ? (
        <div className="grid gap-6 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[30rem] rounded-[1.5rem]" />)}</div>
      ) : plans.length === 0 ? (
        <p className="text-center text-muted">No plans are available right now. Please check back soon.</p>
      ) : (
        <div className="grid gap-8 pt-3 md:grid-cols-3 md:gap-5">
          {plans.map((p) => {
            const isCurrent = current?.planCode === p.code;
            return (
              <div key={p._id} className={highlighted === p.code ? "rounded-[1.6rem] ring-2 ring-gold/60 ring-offset-4 ring-offset-midnight" : ""}>
                <PlanCard
                  plan={p}
                  isCurrent={isCurrent}
                  action={
                    <Button className="w-full" size="lg" variant={p.isPopular ? "primary" : "secondary"} disabled={paymentsClosed} onClick={() => choose(p)}>
                      {paymentsClosed ? "Opening soon" : isCurrent ? <><RefreshCcw /> Renew {p.name}</> : current ? `Switch to ${p.name}` : `Subscribe to ${p.name}`}
                    </Button>
                  }
                />
              </div>
            );
          })}
        </div>
      )}

      <div className="mx-auto mt-14 grid max-w-4xl gap-4 sm:grid-cols-3">
        {[
          { icon: Landmark, t: "Pay by bank or Telebirr", d: "Transfer to one of our accounts from your own bank or wallet app, then upload the receipt." },
          { icon: ShieldCheck, t: "Confirmed by our team", d: "Your plan activates as soon as our team checks the receipt. You'll see the result on the payment page." },
          { icon: RefreshCcw, t: "Fresh credits each period", d: settings?.creditsRollover ? "Unused credits carry over when you renew." : "Each renewal resets your credits; unused credits don't roll over." },
        ].map((x) => (
          <div key={x.t} className="rounded-2xl p-5 ring-1 ring-line">
            <x.icon className="size-5 text-gold" />
            <div className="mt-3 font-medium">{x.t}</div>
            <p className="mt-1 text-sm text-muted">{x.d}</p>
          </div>
        ))}
      </div>

      <ConfirmDialog
        open={!!selected}
        onOpenChange={(o) => !o && !busy && setSelected(null)}
        title={selected ? `${isSamePlan ? "Renew" : "Subscribe to"} ${selected.name}` : ""}
        description="Next you'll see our account details. Transfer the exact amount, then upload your receipt and transaction ID. Your plan activates once our team confirms the payment."
        confirmLabel="Continue to payment"
        loading={busy}
        onConfirm={pay}
      >
        {selected && (
          <div className="space-y-2 rounded-xl bg-midnight/40 p-4 text-sm ring-1 ring-line">
            <Row k="Plan" v={selected.name} />
            <Row k="Contact credits" v={`${selected.contactAllowance}`} />
            <Row k="Billing" v={`${formatMoney(selected.price, selected.currency)} / ${intervalLabel(selected.billingInterval)}`} />
            {current && (
              <p className="border-t border-line pt-2 text-xs text-muted">
                Your new period starts as soon as our team confirms the payment and replaces your current {current.planName} period
                {settings?.creditsRollover ? "; your remaining credits carry over." : `; your ${current.remainingCredits} remaining credit${current.remainingCredits === 1 ? "" : "s"} will not carry over.`}
              </p>
            )}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between gap-4"><span className="text-muted">{k}</span><span className="font-medium">{v}</span></div>;
}
