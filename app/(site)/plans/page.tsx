import type { Metadata } from "next";
import { Suspense } from "react";
import { PlansClient } from "./plans-client";

export const metadata: Metadata = {
  title: "Membership plans",
  description: "VIP, VVIP and Super VVIP memberships. Each opens its own profiles and every level below, with a set number of contact unlocks. Priced in Ethiopian Birr.",
  alternates: { canonical: "/plans" },
};

export default function PlansPage() {
  return (
    <Suspense>
      <PlansClient />
    </Suspense>
  );
}
