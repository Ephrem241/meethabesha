"use client";

import { useQuery } from "@/lib/rpc/react";
import Link from "next/link";
import { PlanCard } from "@/components/profile/plan-card";
import { DiscountBanner, planButtonVariant } from "@/components/profile/plan-price";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";

export function PlansPreview() {
  const plans = useQuery(api.plans.listActive, {});
  if (plans === undefined) {
    return <div className="grid gap-5 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-80 rounded-[1.5rem]" />)}</div>;
  }
  if (plans.length === 0) return <p className="text-center text-muted">Subscription plans will be announced soon.</p>;
  return (
    <>
    <DiscountBanner plans={plans} className="mb-10" />
    <div className="grid gap-6 md:grid-cols-3 md:gap-5">
      {plans.map((p) => (
        <PlanCard
          key={p._id}
          plan={p}
          action={
            <Button asChild variant={planButtonVariant(p.tier)} className="w-full">
              <Link href={`/plans?plan=${p.code}`}>Choose {p.name}</Link>
            </Button>
          }
        />
      ))}
    </div>
    </>
  );
}
