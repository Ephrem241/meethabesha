"use client";

import { useAction, useQuery } from "convex/react";
import { motion } from "framer-motion";
import { CheckCircle2, Clock, Compass, Loader2, XCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { formatMoney } from "@/lib/utils";

/**
 * The redirect back from the provider is NOT proof of payment. This page asks
 * the backend to verify with the provider, then shows the stored status.
 */
export function CheckoutReturn() {
  const ref = useSearchParams().get("ref") ?? "";
  const payment = useQuery(api.payments.getMyPayment, ref ? { reference: ref } : "skip");
  const verify = useAction(api.payments.verifyMyPayment);
  const [checking, setChecking] = useState(false);
  const attempts = useRef(0);

  const run = useCallback(async () => {
    if (!ref) return;
    setChecking(true);
    try {
      await verify({ reference: ref });
    } catch {
      /* status query shows the outcome */
    } finally {
      setChecking(false);
    }
  }, [ref, verify]);

  useEffect(() => {
    run();
  }, [run]);

  // Retry a few times while the provider settles.
  useEffect(() => {
    if (payment?.status !== "pending" || attempts.current >= 5) return;
    const t = setTimeout(() => {
      attempts.current += 1;
      run();
    }, 4000);
    return () => clearTimeout(t);
  }, [payment?.status, run, checking]);

  if (!ref) return <Shell icon={<XCircle className="size-10 text-error" />} title="Missing payment reference" body="We couldn't tell which payment to check." />;
  if (payment === undefined) return <Shell icon={<Loader2 className="size-10 animate-spin text-gold" />} title="Checking your payment…" body="This only takes a moment." />;
  if (payment === null) return <Shell icon={<XCircle className="size-10 text-error" />} title="Payment not found" body="This payment doesn't belong to your account." />;

  if (payment.status === "success") {
    return (
      <Shell
        icon={<motion.div initial={{ scale: 0.5 }} animate={{ scale: 1 }} transition={{ type: "spring" }}><CheckCircle2 className="size-14 text-success" /></motion.div>}
        title={`Welcome to ${payment.planName}`}
        body={`Payment of ${formatMoney(payment.amount, payment.currency)} confirmed. ${payment.credits} contact credits are ready to use.`}
      >
        <Button asChild size="lg"><Link href="/discover"><Compass /> Start discovering</Link></Button>
        <Button asChild size="lg" variant="secondary"><Link href="/account/subscription">View subscription</Link></Button>
      </Shell>
    );
  }
  if (payment.status === "pending") {
    return (
      <Shell icon={<Clock className="size-12 text-warning" />} title="Waiting for confirmation" body="We haven't received confirmation from the payment provider yet. If you completed payment, this page will update automatically.">
        <Button size="lg" onClick={run} loading={checking}>Check again</Button>
        {payment.checkoutUrl && <Button asChild size="lg" variant="secondary"><a href={payment.checkoutUrl}>Return to checkout</a></Button>}
      </Shell>
    );
  }
  return (
    <Shell icon={<XCircle className="size-12 text-error" />} title="Payment not completed" body={payment.failureReason === "amount_or_currency_mismatch" ? "The payment amount didn't match the plan price, so your subscription wasn't activated. Please contact support." : "Your payment was not completed and you have not been charged by us. You can try again any time."}>
      <Button asChild size="lg"><Link href="/plans">Back to plans</Link></Button>
    </Shell>
  );
}

function Shell({ icon, title, body, children }: { icon: React.ReactNode; title: string; body: string; children?: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-lg px-4 py-16">
      <Card className="flex flex-col items-center p-8 text-center">
        {icon}
        <h1 className="mt-5 font-display text-3xl">{title}</h1>
        <p className="mt-3 text-muted">{body}</p>
        {children && <div className="mt-8 flex w-full flex-col gap-2 sm:flex-row sm:justify-center">{children}</div>}
      </Card>
    </div>
  );
}
