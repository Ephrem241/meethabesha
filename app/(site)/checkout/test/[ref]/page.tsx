"use client";

import { useMutation, useQuery } from "convex/react";
import { FlaskConical } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { RequireAuth } from "@/components/auth/require-auth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";
import { formatMoney } from "@/lib/utils";

/** Simulated hosted checkout. Only works when the backend runs in test payment mode. */
export default function TestCheckoutPage() {
  return (
    <RequireAuth>
      <TestCheckout />
    </RequireAuth>
  );
}

function TestCheckout() {
  const { ref } = useParams<{ ref: string }>();
  const reference = decodeURIComponent(ref);
  const info = useQuery(api.payments.testCheckoutInfo, { reference });
  const simulate = useMutation(api.payments.simulateTestPayment);
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  const go = async (outcome: "success" | "failed") => {
    setBusy(outcome);
    try {
      await simulate({ reference, outcome });
      router.push(`/checkout/return?ref=${encodeURIComponent(reference)}`);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <div className="mb-4 flex items-center gap-2 rounded-2xl bg-warning/12 p-3 text-sm text-warning ring-1 ring-warning/30">
        <FlaskConical className="size-4 shrink-0" /> Simulated payment provider — no real money moves.
      </div>
      <Card className="p-7">
        {info === undefined ? (
          <p className="text-muted">Loading…</p>
        ) : info === null ? (
          <p className="text-muted">This test checkout is unavailable. Test payments may be disabled.</p>
        ) : (
          <>
            <p className="text-xs uppercase tracking-widest text-muted">Test checkout</p>
            <h1 className="mt-2 font-display text-3xl">{formatMoney(info.amount, info.currency)}</h1>
            <p className="mt-1 text-sm text-muted">{info.planName} subscription · ref {info.reference.slice(-10)}</p>
            {info.status !== "pending" ? (
              <Button className="mt-8 w-full" onClick={() => router.push(`/checkout/return?ref=${encodeURIComponent(reference)}`)}>See payment status</Button>
            ) : (
              <div className="mt-8 space-y-2">
                <Button className="w-full" size="lg" loading={busy === "success"} disabled={!!busy} onClick={() => go("success")}>Simulate successful payment</Button>
                <Button className="w-full" variant="danger" loading={busy === "failed"} disabled={!!busy} onClick={() => go("failed")}>Simulate failed payment</Button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
