"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { motion } from "framer-motion";
import { Check, Copy, Gem, Lock, MessageCircle, Phone, ShieldCheck, Unlock } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { PlanCard } from "@/components/profile/plan-card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { parseError } from "@/lib/errors";
import { formatDate } from "@/lib/utils";

type Status = FunctionReturnType<typeof api.unlocks.statusForProfile> | undefined;
type Contact = { phone: string | null; whatsapp: string | null; alternativeContact: string | null };
type DialogKind = null | "signin" | "subscribe" | "nocredits" | "confirm" | "success";

export function UnlockPanel({ profileId, profileName, status }: { profileId: Id<"profiles">; profileName: string; status: Status }) {
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [loading, setLoading] = useState(false);
  const [revealed, setRevealed] = useState<{ contact: Contact; remaining: number } | null>(null);
  const unlock = useMutation(api.unlocks.unlock);
  const pathname = usePathname();

  if (status === undefined) return <Skeleton className="h-44 rounded-[1.4rem]" />;
  if (status === null) return null;

  const contact = revealed?.contact ?? (status.signedIn ? status.contact : null);

  const start = () => {
    if (!status.signedIn) return setDialog("signin");
    if (!status.subscription) return setDialog("subscribe");
    if (status.subscription.remainingCredits <= 0) return setDialog("nocredits");
    setDialog("confirm");
  };

  const confirm = async () => {
    setLoading(true);
    try {
      const res = await unlock({ profileId });
      setRevealed({ contact: res.contact, remaining: res.remainingCredits });
      setDialog("success");
    } catch (err) {
      const { code, message } = parseError(err);
      if (code === "NO_SUBSCRIPTION") setDialog("subscribe");
      else if (code === "NO_CREDITS") setDialog("nocredits");
      else {
        setDialog(null);
        toast.error(message);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="overflow-hidden rounded-[1.4rem] bg-gradient-to-br from-plum-2 to-plum ring-1 ring-line">
        {contact ? (
          <div className="p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-2 text-sm text-success"><Unlock className="size-4" /> Contact unlocked{status.signedIn && status.unlockedAt ? ` · ${formatDate(status.unlockedAt)}` : ""}</div>
            <ContactDetails contact={contact} name={profileName} />
          </div>
        ) : !status.contactAvailable ? (
          <div className="p-5 sm:p-6">
            <div className="flex items-center gap-2 font-medium"><Lock className="size-4 text-muted" /> Contact not available</div>
            <p className="mt-2 text-sm text-muted">{profileName} isn&apos;t sharing contact details right now. You can still save this profile to your favorites.</p>
          </div>
        ) : (
          <div className="p-5 sm:p-6">
            <div className="flex items-start gap-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gold/15 text-gold"><Lock className="size-5" /></span>
              <div>
                <h2 className="font-semibold">Contact details are private</h2>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  Unlocking requires an active subscription and uses <span className="text-ivory">one contact credit</span>. Once unlocked, you can reopen this profile any time at no extra cost.
                </p>
              </div>
            </div>
            <div className="mt-4 space-y-2 rounded-xl bg-midnight/40 p-3 ring-1 ring-line" aria-hidden>
              <div className="flex items-center gap-3 text-sm text-muted"><Phone className="size-4" /> <span className="tracking-widest blur-[3px] select-none">+251 9•• ••• •••</span></div>
              <div className="flex items-center gap-3 text-sm text-muted"><MessageCircle className="size-4" /> <span className="blur-[3px] select-none">WhatsApp •••••</span></div>
            </div>
            <Button size="lg" className="mt-5 w-full" onClick={start}>
              <Unlock /> Unlock contact
            </Button>
            {status.signedIn && status.subscription && (
              <p className="mt-3 text-center text-xs text-muted">
                {status.subscription.planName} · {status.subscription.remainingCredits} of {status.subscription.totalCredits} credits left · renews {formatDate(status.subscription.currentPeriodEnd)}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Not signed in */}
      <Dialog open={dialog === "signin"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent title="Sign in to unlock" description="Create a free account or sign in. You'll need an active plan to reveal contact details.">
          <div className="flex flex-col gap-2">
            <Button asChild size="lg"><Link href={`/register?next=${encodeURIComponent(pathname)}`}>Create free account</Link></Button>
            <Button asChild size="lg" variant="secondary"><Link href={`/login?next=${encodeURIComponent(pathname)}`}>I already have an account</Link></Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* No subscription */}
      <Dialog open={dialog === "subscribe"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent title="A subscription is required" description={`Choose a plan to unlock ${profileName}'s contact and others you like.`} className="sm:max-w-3xl">
          <PlansInDialog next={pathname} />
        </DialogContent>
      </Dialog>

      {/* No credits */}
      <Dialog open={dialog === "nocredits"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent title="You're out of credits" description="You've used every contact credit in your current period. Renew or switch to a larger plan to keep connecting — profiles you already unlocked stay available.">
          {status.signedIn && status.subscription && (
            <div className="mb-5 rounded-xl bg-midnight/40 p-4 text-sm ring-1 ring-line">
              <div className="flex justify-between"><span className="text-muted">Plan</span><span>{status.subscription.planName}</span></div>
              <div className="mt-1 flex justify-between"><span className="text-muted">Credits left</span><span>0 of {status.subscription.totalCredits}</span></div>
              <div className="mt-1 flex justify-between"><span className="text-muted">Period ends</span><span>{formatDate(status.subscription.currentPeriodEnd)}</span></div>
            </div>
          )}
          <Button asChild size="lg" className="w-full"><Link href={`/plans?next=${encodeURIComponent(pathname)}`}><Gem /> Renew or change plan</Link></Button>
        </DialogContent>
      </Dialog>

      {/* Confirm */}
      <Dialog open={dialog === "confirm"} onOpenChange={(o) => !o && !loading && setDialog(null)}>
        <DialogContent title={`Unlock ${profileName}'s contact?`} description="This uses one contact credit. You won't be charged again for reopening this profile.">
          {status.signedIn && status.subscription && (
            <div className="flex items-center justify-between rounded-xl bg-midnight/40 p-4 ring-1 ring-line">
              <span className="text-sm text-muted">Credits after unlocking</span>
              <span className="font-display text-2xl">
                {status.subscription.remainingCredits - 1}
                <span className="text-sm text-muted"> / {status.subscription.totalCredits}</span>
              </span>
            </div>
          )}
          <p className="mt-4 flex gap-2 text-xs text-muted"><ShieldCheck className="size-4 shrink-0 text-success" /> Please be respectful. Contacts are shared with consent and misuse can lead to account suspension.</p>
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={() => setDialog(null)} disabled={loading}>Cancel</Button>
            <Button onClick={confirm} loading={loading}><Unlock /> Use 1 credit</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Success */}
      <Dialog open={dialog === "success"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent title="Contact unlocked" description={`You can now reach ${profileName} directly.`}>
          <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }} className="mx-auto mb-5 grid size-16 place-items-center rounded-full bg-success/15 text-success ring-8 ring-success/5">
            <Check className="size-8" />
          </motion.div>
          {revealed && <ContactDetails contact={revealed.contact} name={profileName} />}
          {revealed && <p className="mt-4 text-center text-sm text-muted">{revealed.remaining} contact credit{revealed.remaining === 1 ? "" : "s"} remaining</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}

function PlansInDialog({ next }: { next: string }) {
  const plans = useQuery(api.plans.listActive, {});
  if (!plans) return <Skeleton className="h-48" />;
  return (
    <>
      <div className="grid gap-5 pt-3 sm:grid-cols-3">
        {plans.map((p) => (
          <PlanCard key={p._id} plan={p} compact action={<Button asChild size="sm" variant={p.isPopular ? "primary" : "secondary"} className="w-full"><Link href={`/plans?plan=${p.code}&next=${encodeURIComponent(next)}`}>Choose</Link></Button>} />
        ))}
      </div>
      <Button asChild variant="link" className="mt-4"><Link href={`/plans?next=${encodeURIComponent(next)}`}>Compare all plan features →</Link></Button>
    </>
  );
}

function waLink(n: string) {
  return `https://wa.me/${n.replace(/[^\d]/g, "")}`;
}

export function ContactDetails({ contact, name }: { contact: Contact; name: string }) {
  const copy = async (v: string) => {
    try {
      await navigator.clipboard.writeText(v);
      toast.success("Number copied");
    } catch {
      toast.error("Couldn't copy — please copy it manually.");
    }
  };
  return (
    <div className="space-y-3">
      {contact.phone && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-midnight/50 p-3.5 ring-1 ring-line">
          <div className="min-w-0">
            <div className="text-xs text-muted">Phone</div>
            <a href={`tel:${contact.phone.replace(/\s/g, "")}`} className="block truncate font-medium tracking-wide">{contact.phone}</a>
          </div>
          <div className="flex gap-1.5">
            <Button size="icon" variant="secondary" onClick={() => copy(contact.phone!)} aria-label="Copy phone number"><Copy /></Button>
            <Button size="icon" variant="secondary" asChild><a href={`tel:${contact.phone.replace(/\s/g, "")}`} aria-label={`Call ${name}`}><Phone /></a></Button>
          </div>
        </div>
      )}
      {contact.whatsapp && (
        <Button asChild size="lg" className="w-full bg-[#1f9d55] shadow-none hover:bg-[#23b062]">
          <a href={waLink(contact.whatsapp)} target="_blank" rel="noopener noreferrer"><MessageCircle /> Message on WhatsApp</a>
        </Button>
      )}
      {contact.alternativeContact && (
        <div className="rounded-xl bg-midnight/50 p-3.5 text-sm ring-1 ring-line">
          <div className="text-xs text-muted">Other contact</div>
          <div className="mt-0.5 break-words">{contact.alternativeContact}</div>
        </div>
      )}
    </div>
  );
}
