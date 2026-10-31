"use client";

import { useAction, useQuery } from "convex/react";
import { FlaskConical, Info, Lock, RefreshCcw, ShieldCheck } from "lucide-react";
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
  const startCheckout = useAction(api.payments.startCheckout);
  const [selected, setSelected] = useState<PublicPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const highlighted = params.get("plan");
  const current = viewer?.subscription;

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
      const { checkoutUrl } = await startCheckout({ planId: selected._id });
      window.location.assign(checkoutUrl);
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

      {settings?.paymentMode === "test" && (
        <div className="mx-auto mb-8 flex max-w-2xl items-start gap-3 rounded-2xl bg-warning/10 p-4 text-sm text-warning ring-1 ring-warning/30">
          <FlaskConical className="mt-0.5 size-4 shrink-0" />
          <p><strong>Test mode.</strong> Payments are simulated and no money is charged. Do not use this mode in production.</p>
        </div>
      )}
      {settings?.paymentMode === "disabled" && (
        <div className="mx-auto mb-8 flex max-w-2xl items-start gap-3 rounded-2xl bg-ivory/6 p-4 text-sm text-ivory/85 ring-1 ring-line">
          <Info className="mt-0.5 size-4 shrink-0 text-gold" />
          <p>Online payments are not available yet. Plans are shown for reference and will open for purchase soon.</p>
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
                    <Button className="w-full" size="lg" variant={p.isPopular ? "primary" : "secondary"} disabled={settings?.paymentMode === "disabled"} onClick={() => choose(p)}>
                      {isCurrent ? <><RefreshCcw /> Renew {p.name}</> : current ? `Switch to ${p.name}` : `Subscribe to ${p.name}`}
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
          { icon: ShieldCheck, t: "Verified before activation", d: "Your plan activates only after we confirm the payment with our provider." },
          { icon: Lock, t: "Secure checkout", d: "You pay on the provider's secure page. We never see your payment credentials." },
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
        description="You'll be taken to our payment provider's secure checkout to complete payment."
        confirmLabel={selected ? `Pay ${formatMoney(selected.price, selected.currency)}` : "Pay"}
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
                Your new period starts as soon as payment is confirmed and replaces your current {current.planName} period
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
