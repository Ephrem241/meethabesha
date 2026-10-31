import type { Metadata } from "next";
import { Suspense } from "react";
import { PlansClient } from "./plans-client";

export const metadata: Metadata = {
  title: "Subscription plans",
  description: "Choose VIP, VVIP or Super VVIP. Monthly plans with contact unlocks, priced in Ethiopian Birr.",
  alternates: { canonical: "/plans" },
};

export default function PlansPage() {
  return (
    <Suspense>
      <PlansClient />
    </Suspense>
  );
}
