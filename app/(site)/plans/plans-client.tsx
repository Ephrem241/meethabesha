"use client";

import { useQuery } from "convex/react";
import { Info, Landmark, Lock, RefreshCcw, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PlanCard } from "@/components/profile/plan-card";
import { Button } from "@/components/ui/button";
import { PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { describeAccess } from "@/convex/lib/tiers";
import { useViewer } from "@/hooks/use-viewer";
import { planActionLabel } from "@/lib/membership";
import { formatDate } from "@/lib/utils";

export function PlansClient() {
  const plans = useQuery(api.plans.listActive, {});
  const settings = useQuery(api.settings.publicSettings, {});
  const { viewer } = useViewer();
  const params = useSearchParams();
  const highlighted = params.get("plan");
  const premiumRedirect = params.get("reason") === "premium";
  const next = params.get("next");
  const current = viewer?.subscription;
  const paymentsClosed = settings?.paymentsOpen === false;
  const canOpenPayments = !!viewer?.permissions.includes("settings.manage");

  const checkoutHref = (code: string) => {
    const target = `/checkout?plan=${encodeURIComponent(code)}${next ? `&next=${encodeURIComponent(next)}` : ""}`;
    return viewer ? target : `/login?next=${encodeURIComponent(target)}`;
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-14">
      <PageHeader
        eyebrow="Membership"
        title="Choose your membership"
        description="Each membership opens its own profiles and every level below it. Unlocks are counted per unique profile — reopening someone you've unlocked is always free."
        className="text-center sm:block [&>div]:mx-auto"
      />

      {premiumRedirect && (
        <div className="mx-auto mb-8 flex max-w-2xl items-start gap-3 rounded-2xl bg-rose/10 p-4 text-sm ring-1 ring-rose/30">
          <Lock className="mt-0.5 size-4 shrink-0 text-rose" />
          <p>That profile is for members. Choose a membership that includes it to see full photos and unlock contact details.</p>
        </div>
      )}

      {paymentsClosed && (
        <div className="mx-auto mb-8 flex max-w-2xl items-start gap-3 rounded-2xl bg-ivory/6 p-4 text-sm text-ivory/85 ring-1 ring-line">
          <Info className="mt-0.5 size-4 shrink-0 text-gold" />
          {canOpenPayments ? (
            <p>
              Memberships are switched off because no payment account is active.{" "}
              <Link href="/admin/settings" className="font-medium text-gold underline-offset-4 hover:underline">Add a bank or Telebirr account in Settings</Link>{" "}
              to open them.
            </p>
          ) : (
            <p>Payments are not open yet. Memberships are shown for reference and will open for purchase soon.</p>
          )}
        </div>
      )}

      {current && (
        <div className="mx-auto mb-10 flex max-w-2xl flex-col items-center justify-between gap-2 rounded-2xl bg-gold/10 p-4 text-sm ring-1 ring-gold/25 sm:flex-row">
          <span>
            You&apos;re on <strong>{current.planName}</strong> ({describeAccess(current.tier)}) · {current.remainingCredits} of {current.totalCredits} unlocks left
          </span>
          <span className="text-muted">Expires {formatDate(current.currentPeriodEnd)}</span>
        </div>
      )}

      {plans === undefined ? (
        <div className="grid gap-6 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[30rem] rounded-[1.5rem]" />)}</div>
      ) : plans.length === 0 ? (
        <p className="text-center text-muted">No memberships are available right now. Please check back soon.</p>
      ) : (
        <div className="grid gap-8 pt-3 md:grid-cols-3 md:gap-5">
          {plans.map((p) => {
            const isCurrent = !!current && current.tier === p.tier;
            return (
              <div key={p._id} className={highlighted === p.code ? "rounded-[1.6rem] ring-2 ring-gold/60 ring-offset-4 ring-offset-midnight" : ""}>
                <PlanCard
                  plan={p}
                  isCurrent={isCurrent}
                  action={
                    paymentsClosed ? (
                      <Button className="w-full" size="lg" variant="secondary" disabled>Opening soon</Button>
                    ) : (
                      <Button asChild className="w-full" size="lg" variant={p.isPopular ? "primary" : "secondary"}>
                        <Link href={checkoutHref(p.code)}>
                          {isCurrent && <RefreshCcw />} {planActionLabel(p.name, p.tier, current?.tier)}
                        </Link>
                      </Button>
                    )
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
          { icon: ShieldCheck, t: "Confirmed by our team", d: "Your membership activates only after our team verifies the payment. You'll see the result on the payment page." },
          {
            icon: RefreshCcw,
            t: "Renew any time",
            d: settings?.creditsRollover
              ? "Renewing early adds a full period to your current end date, and unused unlocks carry over."
              : "Renewing early adds a full period to your current end date. Each new period comes with a fresh set of unlocks.",
          },
        ].map((x) => (
          <div key={x.t} className="rounded-2xl p-5 ring-1 ring-line">
            <x.icon className="size-5 text-gold" />
            <div className="mt-3 font-medium">{x.t}</div>
            <p className="mt-1 text-sm text-muted">{x.d}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
