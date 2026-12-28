import type { Metadata } from "next";
import { api } from "@/convex/_generated/api";
import { tryFetchQuery } from "@/lib/convex-server";
import { pageMetadata } from "@/lib/seo";
import { getSiteTexts } from "@/lib/site-texts";
import { PlansClient } from "./plans-client";

export const metadata: Metadata = pageMetadata({
  title: "Membership plans",
  description:
    "Compare VIP, VVIP and Super VVIP memberships for Habesha dating: verified profiles and contact unlocks, priced in Ethiopian Birr.",
  path: "/plans",
});

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

/**
 * Server-rendered so the plans and their prices are in the HTML for search
 * engines and first paint; the client keeps them live afterwards.
 */
export default async function PlansPage({ searchParams }: Props) {
  const sp = await searchParams;
  const [plans, t] = await Promise.all([tryFetchQuery(api.plans.listActive, {}), getSiteTexts()]);
  return (
    <PlansClient
      intro={{ eyebrow: t["plans.eyebrow"], title: t["plans.title"], body: t["plans.body"] }}
      highlighted={one(sp.plan)}
      premiumRedirect={one(sp.reason) === "premium"}
      next={one(sp.next)}
      initialPlans={plans.ok ? plans.value : undefined}
    />
  );
}
