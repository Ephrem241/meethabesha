import { Suspense } from "react";
import { RequireAuth } from "@/components/auth/require-auth";
import { StartCheckout } from "./start-checkout";

export const metadata = { title: "Checkout", robots: { index: false } };

export default function CheckoutPage() {
  return (
    <RequireAuth>
      <Suspense>
        <StartCheckout />
      </Suspense>
    </RequireAuth>
  );
}
