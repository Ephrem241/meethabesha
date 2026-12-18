"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import type { FunctionReturnType } from "convex/server";
import { m } from "framer-motion";
import { CheckCircle2, Clock, Compass, Copy, ImageUp, Landmark, Loader2, XCircle } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/input";
import { Card } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { describeAccess } from "@/convex/lib/tiers";
import { errorMessage } from "@/lib/errors";
import { ACCEPTED_IMAGES, MAX_IMAGE_BYTES, uploadImages } from "@/lib/upload";
import { formatDateTime, formatMoney } from "@/lib/utils";
import { CheckoutSteps } from "../checkout-steps";

/**
 * Manual payment page: show our accounts, collect the receipt, then wait for
 * staff to approve. The status updates live.
 */
export function ManualCheckout() {
  const { ref } = useParams<{ ref: string }>();
  const reference = decodeURIComponent(ref);
  const payment = useQuery(api.payments.getMyPayment, { reference });

  if (payment === undefined) return <Shell icon={<Loader2 className="size-10 animate-spin text-gold" />} title="Loading your payment…" />;
  if (payment === null) return <Shell icon={<XCircle className="size-10 text-error" />} title="Payment not found" body="This payment doesn't belong to your account." />;

  if (payment.status === "success") {
    return (
      <Shell
        step={3}
        icon={<m.div initial={{ scale: 0.5 }} animate={{ scale: 1 }} transition={{ type: "spring" }}><CheckCircle2 className="size-14 text-success" /></m.div>}
        title={`Welcome to ${payment.planName}`}
        body={`Your payment of ${formatMoney(payment.amount, payment.currency)} was confirmed. Your membership opens ${describeAccess(payment.tier)} profiles, and ${payment.credits} contact unlocks are ready to use.`}
      >
        <Button asChild size="lg"><Link href="/profiles"><Compass /> Start discovering</Link></Button>
        <Button asChild size="lg" variant="secondary"><Link href="/dashboard/subscription">View membership</Link></Button>
      </Shell>
    );
  }

  if (payment.status === "pending" && payment.proofSubmitted) {
    return (
      <Shell
        step={2}
        icon={<Clock className="size-12 text-warning" />}
        title="Waiting for confirmation"
        body="We received your receipt. Our team will check it and activate your plan. This page updates by itself, so you can leave and come back any time."
      >
        <div className="w-full space-y-2 rounded-2xl bg-midnight/50 p-4 text-left text-sm ring-1 ring-line">
          <Row k="Plan" v={payment.planName} />
          <Row k="Amount" v={formatMoney(payment.amount, payment.currency)} />
          <Row k="Payment code" v={payment.reference} mono />
          {payment.transactionRef && <Row k="Transaction ID" v={payment.transactionRef} mono />}
          {payment.paidTo && <Row k="Paid to" v={`${payment.paidTo.label} · ${payment.paidTo.accountNumber}`} />}
          {payment.proofSubmittedAt && <Row k="Submitted" v={formatDateTime(payment.proofSubmittedAt)} />}
        </div>
      </Shell>
    );
  }

  if (payment.status === "pending") return <PayAndUpload payment={payment} />;

  if (payment.failureReason === "proof_rejected") {
    return (
      <Shell icon={<XCircle className="size-12 text-error" />} title="We couldn't confirm this payment" body={payment.reviewNote ? `Reason: ${payment.reviewNote}` : "Your receipt could not be confirmed."}>
        <Button asChild size="lg"><Link href={`/plans?plan=${encodeURIComponent(payment.planCode)}`}>Try again</Link></Button>
      </Shell>
    );
  }
  if (payment.status === "refunded" || payment.status === "refund_pending") {
    return <Shell icon={<Landmark className="size-12 text-gold" />} title={payment.status === "refunded" ? "Payment refunded" : "Refund in progress"} body="This payment has been refunded and its plan is no longer active." />;
  }
  return (
    <Shell icon={<XCircle className="size-12 text-error" />} title="This payment has expired" body="No receipt was uploaded in time. If you already transferred the money, start again and upload your receipt, or contact support.">
      <Button asChild size="lg"><Link href="/plans">Back to plans</Link></Button>
    </Shell>
  );
}

type Payment = NonNullable<FunctionReturnType<typeof api.payments.getMyPayment>>;

function PayAndUpload({ payment }: { payment: Payment }) {
  const accounts = useQuery(api.paymentAccounts.listActive, {});
  const getUploadUrl = useMutation(api.payments.generateProofUploadUrl);
  const submitProof = useMutation(api.payments.submitProof);
  const [accountId, setAccountId] = useState<Id<"paymentAccounts"> | "">("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (accounts?.length === 1 && !accountId) setAccountId(accounts[0]._id);
  }, [accounts, accountId]);

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const pickFile = (f: File | undefined) => {
    if (!f) return;
    if (!ACCEPTED_IMAGES.split(",").includes(f.type)) return toast.error("Please choose a JPEG, PNG, WebP or AVIF image.");
    if (f.size > MAX_IMAGE_BYTES) return toast.error("The image must be 8 MB or smaller.");
    setFile(f);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountId) return toast.error("Choose the account you paid to.");
    if (!file) return toast.error("Upload a screenshot or photo of your receipt.");
    setBusy(true);
    try {
      const [storageId] = await uploadImages([file], () => getUploadUrl());
      await submitProof({ reference: payment.reference, storageId, accountId });
      toast.success("Receipt sent. We'll confirm it shortly.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 py-10 sm:py-14">
      <CheckoutSteps current={1} className="mb-8" />
      <div>
        <p className="eyebrow">{payment.planName} plan</p>
        <h1 className="mt-2 font-display text-3xl sm:text-4xl">Complete your payment</h1>
      </div>

      <Card>
        <StepTitle n={1} title="Transfer the exact amount" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <CopyBox label="Amount" value={formatMoney(payment.amount, payment.currency)} copyValue={String(payment.amount)} />
          <CopyBox label="Payment code" value={payment.reference} mono />
        </div>
        <p className="mt-3 text-sm text-muted">Write the payment code in the transfer reason or remark so we can match your payment quickly.</p>

        <AccountsList accounts={accounts} />
      </Card>

      <Card>
        <StepTitle n={2} title="Upload your receipt" />
        <form className="mt-4 space-y-4" onSubmit={submit}>
          <Field label="Account you paid to" htmlFor="pp-account">
            <Select id="pp-account" required value={accountId} onChange={(e) => setAccountId(e.target.value as Id<"paymentAccounts">)}>
              <option value="" disabled>Choose an account</option>
              {accounts?.map((a) => <option key={a._id} value={a._id}>{a.label} · {a.accountNumber}</option>)}
            </Select>
          </Field>
          <div>
            <span className="mb-1.5 block text-[13px] font-medium tracking-wide text-ivory/85">Receipt screenshot</span>
            <label htmlFor="pp-file" className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-ivory/20 bg-midnight/40 p-6 text-center text-sm text-muted transition hover:border-gold/60 hover:bg-gold/[0.04]">
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt="Receipt preview" className="max-h-64 rounded-lg object-contain" />
              ) : (
                <ImageUp className="size-7 text-gold" />
              )}
              <span>{file ? `${file.name} · tap to change` : "Tap to choose a screenshot or photo (max 8 MB)"}</span>
            </label>
            <input id="pp-file" type="file" accept={ACCEPTED_IMAGES} className="sr-only" onChange={(e) => pickFile(e.target.files?.[0])} />
          </div>
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!accounts?.length}>Submit for confirmation</Button>
        </form>
      </Card>
    </div>
  );
}

type PublicAccount = FunctionReturnType<typeof api.paymentAccounts.listActive>[number];

/** Our active bank and Telebirr accounts. Public, so guests can pay before creating an account. */
export function AccountsList({ accounts }: { accounts: PublicAccount[] | undefined }) {
  return (
    <div className="mt-5 space-y-3">
      {accounts === undefined ? (
        <div className="shimmer h-24 rounded-2xl" />
      ) : accounts.length === 0 ? (
        <p className="text-sm text-error">No payment accounts are available right now. Please try again later.</p>
      ) : (
        accounts.map((a) => (
          <div key={a._id} className="rounded-2xl bg-midnight/50 p-4 ring-1 ring-gold/15">
            <div className="flex items-center gap-2.5 font-medium"><AccountLogo label={a.label} /> {a.label}</div>
            <div className="mt-1 text-sm text-muted">{a.accountName}</div>
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="font-mono text-lg tracking-wide">{a.accountNumber}</span>
              <CopyButton value={a.accountNumber} label={`Copy ${a.label} account number`} />
            </div>
            {a.instructions && <p className="mt-2 text-xs text-muted">{a.instructions}</p>}
          </div>
        ))
      )}
    </div>
  );
}

/** Telebirr or CBE logo when the account label names one, otherwise a generic bank icon. */
function logoFor(label: string): { src: string; alt: string } | null {
  const l = label.toLowerCase();
  if (l.includes("telebirr")) return { src: "/payments/telebirr.jpg", alt: "Telebirr" };
  if (/\bcbe\b/.test(l) || l.includes("commercial bank")) return { src: "/payments/cbe.jpg", alt: "Commercial Bank of Ethiopia" };
  return null;
}

function AccountLogo({ label }: { label: string }) {
  const logo = logoFor(label);
  if (!logo) return <Landmark className="size-4 text-gold" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={logo.src} alt={logo.alt} className="size-9 shrink-0 rounded-lg bg-white object-contain p-0.5" />;
}

export function StepTitle({ n, title }: { n: number; title: string }) {
  return (
    <h2 className="flex items-center gap-3 font-display text-xl">
      <span className="grid size-8 place-items-center rounded-full bg-gold/15 font-sans text-sm font-semibold text-gold ring-1 ring-gold/35">{n}</span>
      {title}
    </h2>
  );
}

function CopyButton({ value, label }: { value: string; label: string }) {
  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast.success("Copied");
        } catch {
          toast.error("Couldn't copy. Please copy it manually.");
        }
      }}
    >
      <Copy />
    </Button>
  );
}

export function CopyBox({ label, value, copyValue, mono }: { label: string; value: string; copyValue?: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-2xl bg-midnight/50 p-3.5 ring-1 ring-line">
      <div>
        <div className="text-xs text-muted">{label}</div>
        <div className={mono ? "mt-0.5 font-mono text-lg tracking-wide" : "mt-0.5 font-display text-2xl"}>{value}</div>
      </div>
      <CopyButton value={copyValue ?? value} label={`Copy ${label.toLowerCase()}`} />
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted">{k}</span>
      <span className={mono ? "font-mono" : "font-medium"}>{v}</span>
    </div>
  );
}

function Shell({ icon, title, body, children, step }: { icon: React.ReactNode; title: string; body?: string; children?: React.ReactNode; step?: number }) {
  return (
    <div className="mx-auto max-w-lg px-4 py-12 sm:py-16">
      {step !== undefined && <CheckoutSteps current={step} className="mb-8" />}
      <Card className="hairline-gold relative flex flex-col items-center overflow-hidden p-8 text-center sm:p-10">
        <div className="pointer-events-none absolute -top-20 left-1/2 size-56 -translate-x-1/2 rounded-full bg-rose/15 blur-3xl" aria-hidden />
        <div className="relative">{icon}</div>
        <h1 className="relative mt-5 font-display text-3xl">{title}</h1>
        {body && <p className="relative mt-3 leading-relaxed text-muted">{body}</p>}
        {children && <div className="relative mt-8 flex w-full flex-col gap-2 sm:flex-row sm:justify-center">{children}</div>}
      </Card>
    </div>
  );
}
