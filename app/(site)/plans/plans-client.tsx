"use client";

import { useQuery } from "@/lib/rpc/react";
import { Check, Info, Landmark, Lock, RefreshCcw, ShieldCheck, Snowflake } from "lucide-react";
import Link from "next/link";
import { PlanCard } from "@/components/profile/plan-card";
import { DiscountBanner, planButtonVariant, PlanPrice } from "@/components/profile/plan-price";
import { TierBadge } from "@/components/profile/tier-badge";
import { ChristmasLights, Snowfall } from "@/components/site/christmas";
import { GoldText } from "@/components/site/rich-text";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { describeAccess, MEMBERSHIP_TIERS, TIER_LABEL } from "@/convex/lib/tiers";
import { useViewer } from "@/hooks/use-viewer";
import { planActionLabel } from "@/lib/membership";
import type { PublicPlan } from "@/lib/types";
import { cn, formatDate, intervalLabel } from "@/lib/utils";

export function PlansClient({
  intro,
  highlighted,
  premiumRedirect,
  next,
  initialPlans,
}: {
  /** Editable in /admin/texts. */
  intro: { eyebrow: string; title: string; body: string };
  highlighted: string | null;
  premiumRedirect: boolean;
  next: string | null;
  /** Server-fetched plans, shown until the live query connects. */
  initialPlans?: PublicPlan[];
}) {
  const plans = useQuery(api.plans.listActive, {}) ?? initialPlans;
  const settings = useQuery(api.settings.publicSettings, {});
  const { viewer } = useViewer();
  const current = viewer?.subscription;
  const paymentsClosed = settings?.paymentsOpen === false;
  const canOpenPayments = !!viewer?.permissions.includes("settings.manage");

  // Guests go straight to checkout too: they create an account there, after paying and before uploading the receipt.
  const checkoutHref = (code: string) => `/checkout?plan=${encodeURIComponent(code)}${next ? `&next=${encodeURIComponent(next)}` : ""}`;

  return (
    <div className="relative overflow-hidden">
    <div className="pointer-events-none absolute inset-x-0 top-0 h-[28rem] bg-[radial-gradient(ellipse_55%_80%_at_50%_0%,rgba(200,45,105,0.2),transparent_70%)]" aria-hidden />
    <div className="pointer-events-none absolute -left-40 top-[30rem] size-96 rounded-full bg-gold/[0.06] blur-3xl" aria-hidden />
    <Snowfall />
    <ChristmasLights />
    <div className="relative mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-14">
      <div className="mx-auto mb-10 max-w-2xl text-center sm:mb-14">
        <div data-festive className="mb-6 mt-4">
          <p className="inline-flex items-center gap-2 rounded-full bg-[#d62839]/15 px-4 py-2 text-sm font-medium ring-1 ring-[#d62839]/45">
            <Snowflake className="size-4 text-gold-soft" aria-hidden /> Merry Christmas &amp; Melkam Genna
          </p>
        </div>
        <p className="eyebrow flex items-center justify-center gap-3">
          <span className="h-px w-8 bg-gradient-to-l from-gold to-transparent" aria-hidden />
          {intro.eyebrow}
          <span className="h-px w-8 bg-gradient-to-r from-gold to-transparent" aria-hidden />
        </p>
        <h1 className="mt-3 font-display text-4xl leading-tight sm:text-[3.2rem]">
          <GoldText text={intro.title} />
        </h1>
        <p className="mt-4 leading-relaxed text-muted">
          {intro.body}
        </p>
      </div>

      {premiumRedirect && (
        <div className="mx-auto mb-8 flex max-w-2xl items-start gap-3 rounded-2xl bg-rose/10 p-4 text-sm ring-1 ring-rose/30">
          <Lock className="mt-0.5 size-4 shrink-0 text-rose" />
          <p>That profile is for members. Choose a membership that includes it to view the profile and unlock contact details.</p>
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
        <div className="mx-auto mb-12 flex max-w-2xl flex-col items-center justify-between gap-2 rounded-2xl bg-gold/[0.08] p-4 text-sm ring-1 ring-gold/30 sm:flex-row">
          <span>
            You&apos;re on <strong>{current.planName}</strong> ({describeAccess(current.tier)}) · {current.remainingCredits} of {current.totalCredits} unlocks left
          </span>
          <span className="text-muted">Expires {formatDate(current.currentPeriodEnd)}</span>
        </div>
      )}

      <DiscountBanner plans={plans} className="mb-12" />

      {plans === undefined ? (
        <div className="grid gap-6 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[30rem] rounded-[1.75rem]" />)}</div>
      ) : plans.length === 0 ? (
        <p className="text-center text-muted">No memberships are available right now. Please check back soon.</p>
      ) : (
        <div className="grid gap-9 pt-3 md:grid-cols-3 md:gap-5">
          <h2 className="sr-only">Membership plans</h2>
          {plans.map((p) => {
            const isCurrent = !!current && current.tier === p.tier;
            return (
              <div key={p._id} className={highlighted === p.code ? "rounded-[1.85rem] ring-2 ring-gold/60 ring-offset-4 ring-offset-midnight" : ""}>
                <PlanCard
                  plan={p}
                  isCurrent={isCurrent}
                  action={
                    paymentsClosed ? (
                      <Button className="w-full" size="lg" variant="secondary" disabled>Opening soon</Button>
                    ) : (
                      <Button asChild className="w-full" size="lg" variant={planButtonVariant(p.tier)}>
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

      {plans && plans.length > 1 && <ComparisonTable plans={plans} />}
      {plans && plans.length > 1 && <MobileComparison plans={plans} />}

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
          <div key={x.t} className="rounded-2xl bg-ivory/[0.02] p-5 ring-1 ring-line transition hover:ring-gold/25">
            <span className="grid size-10 place-items-center rounded-xl bg-gold/10 text-gold ring-1 ring-gold/25"><x.icon className="size-5" /></span>
            <div className="mt-4 font-medium">{x.t}</div>
            <p className="mt-1 text-sm leading-relaxed text-muted">{x.d}</p>
          </div>
        ))}
      </div>
    </div>
    </div>
  );
}

/** Side-by-side summary of the active plans (tablet and up). Uses only the plans' own data. */
function ComparisonTable({ plans }: { plans: PublicPlan[] }) {
  const rows: { label: string; cell: (p: PublicPlan) => React.ReactNode }[] = [
    { label: "Price", cell: (p) => <PlanPrice plan={p} className="text-lg" /> },
    { label: "Duration", cell: (p) => `1 ${intervalLabel(p.billingInterval)}` },
    { label: "Contact unlocks", cell: (p) => <span className="text-gradient-gold font-display text-xl">{p.contactAllowance}</span> },
    ...MEMBERSHIP_TIERS.map((c) => ({
      label: `${TIER_LABEL[c]} profiles`,
      cell: (p: PublicPlan) =>
        p.accessibleCategories.includes(c) ? (
          <Check className="mx-auto size-5 text-success" aria-label="Included" />
        ) : (
          <Lock className="mx-auto size-4 text-muted/50" aria-label="Not included" />
        ),
    })),
  ];
  return (
    <div className="mt-16 hidden md:block">
      <h2 className="text-center font-display text-3xl">Compare memberships</h2>
      <div className="mx-auto mt-8 max-w-4xl overflow-hidden rounded-[1.5rem] ring-1 ring-line">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-plum-2/70">
              <th scope="col" className="px-5 py-4 text-left font-medium text-muted"><span className="sr-only">Feature</span></th>
              {plans.map((p) => (
                <th key={p._id} scope="col" className={cn("px-5 py-4 text-center", p.isPopular && "bg-rose/10")}>
                  <div className="flex flex-col items-center gap-1.5">
                    <span className="font-display text-lg">{p.name}</span>
                    {p.tier && p.name !== TIER_LABEL[p.tier] && <TierBadge tier={p.tier} />}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.label} className="bg-plum/40 transition hover:bg-plum/70">
                <th scope="row" className="px-5 py-3.5 text-left font-normal text-ivory/75">{r.label}</th>
                {plans.map((p) => (
                  <td key={p._id} className={cn("px-5 py-3.5 text-center text-ivory/90", p.isPopular && "bg-rose/[0.06]")}>{r.cell(p)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Phones: the same comparison as a compact grid that fits a 360px screen. */
function MobileComparison({ plans }: { plans: PublicPlan[] }) {
  const cols = { gridTemplateColumns: `minmax(0,1.3fr) repeat(${plans.length}, minmax(0,1fr))` };
  const rows: { label: string; cell: (p: PublicPlan) => React.ReactNode }[] = [
    { label: "Price", cell: (p) => <PlanPrice plan={p} className="text-[13px]" /> },
    { label: "Unlocks", cell: (p) => <span className="text-gradient-gold font-display text-lg">{p.contactAllowance}</span> },
    ...MEMBERSHIP_TIERS.map((c) => ({
      label: `${TIER_LABEL[c]} profiles`,
      cell: (p: PublicPlan) =>
        p.accessibleCategories.includes(c) ? <Check className="mx-auto size-4 text-success" aria-label="Included" /> : <Lock className="mx-auto size-3.5 text-muted/50" aria-label="Not included" />,
    })),
  ];
  return (
    <div className="mt-12 md:hidden">
      <h2 className="text-center font-display text-2xl">Compare memberships</h2>
      <div className="mt-5 overflow-hidden rounded-[1.25rem] text-sm ring-1 ring-line" role="table" aria-label="Compare memberships">
        <div role="row" className="grid items-center bg-plum-2/70" style={cols}>
          <span role="columnheader" className="sr-only">Feature</span>
          {plans.map((p) => (
            <span key={p._id} role="columnheader" className={cn("truncate px-1.5 py-3 text-center font-display text-[15px]", p.isPopular && "bg-rose/10")}>
              {p.name}
            </span>
          ))}
        </div>
        {rows.map((r) => (
          <div key={r.label} role="row" className="grid items-center border-t border-line bg-plum/40" style={cols}>
            <span role="rowheader" className="px-3 py-3 text-[13px] leading-tight text-ivory/75">{r.label}</span>
            {plans.map((p) => (
              <span key={p._id} role="cell" className={cn("px-1 py-3 text-center text-ivory/90", p.isPopular && "bg-rose/[0.06]")}>
                {r.cell(p)}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
