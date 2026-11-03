import { RequireAuth } from "@/components/auth/require-auth";
import { ManualCheckout } from "./checkout-client";

export const metadata = { title: "Complete your payment", robots: { index: false } };

export default function Page() {
  return (
    <RequireAuth>
      <ManualCheckout />
    </RequireAuth>
  );
}
