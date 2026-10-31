import { Suspense } from "react";
import { RequireAuth } from "@/components/auth/require-auth";
import { CheckoutReturn } from "./return-client";

export const metadata = { title: "Payment status", robots: { index: false } };

export default function Page() {
  return (
    <RequireAuth>
      <Suspense>
        <CheckoutReturn />
      </Suspense>
    </RequireAuth>
  );
}
