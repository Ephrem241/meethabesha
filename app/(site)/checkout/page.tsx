import { Suspense } from "react";
import { StartCheckout } from "./start-checkout";

export const metadata = { title: "Checkout", robots: { index: false } };

// Open to guests: they can pick a plan and see where to pay, but must create an
// account before uploading the receipt (/checkout/[ref] stays behind RequireAuth).
export default function CheckoutPage() {
  return (
    <Suspense>
      <StartCheckout />
    </Suspense>
  );
}
