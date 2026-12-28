"use client";

import { useMutation, useQuery } from "@/lib/rpc/react";
import type { FunctionReturnType } from "convex/server";
import { Check, Gem, Lock, MessageCircle, Phone, ShieldCheck, Unlock } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ContactDetails, type Contact } from "@/components/profile/contact-details";
import { PlanCard } from "@/components/profile/plan-card";
import { planButtonVariant } from "@/components/profile/plan-price";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { TIER_LABEL, type MembershipTier } from "@/convex/lib/tiers";
import { parseError } from "@/lib/errors";
import { cn, formatDate } from "@/lib/utils";

type Status = FunctionReturnType<typeof api.unlocks.statusForProfile> | undefined;
type DialogKind = null | "signin" | "subscribe" | "upgrade" | "nocredits" | "confirm" | "success";

export function UnlockPanel({ profileId, profileName, status }: { profileId: Id<"profiles">; profileName: string; status: Status }) {
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [loading, setLoading] = useState(false);
  const [revealed, setRevealed] = useState<{ contact: Contact; remaining: number } | null>(null);
  const unlock = useMutation(api.unlocks.unlock);
  const pathname = usePathname();
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelVisible, setPanelVisible] = useState(true);
  const ready = status !== undefined && status !== null;

  // The sticky phone bar shows only while the panel itself is off screen.
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setPanelVisible(!!e?.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [ready]);

  if (status === undefined) return <Skeleton className="h-48 rounded-[1.5rem]" />;
  if (status === null) return null;

  const contact = revealed?.contact ?? (status.signedIn ? status.contact : null);
  const category = status.category;
  // Unlocked before, but the current membership no longer covers it (expired or downgraded).
  const lockedUnlock = status.signedIn && status.unlocked && !contact && status.contactAvailable;

  const start = () => {
    if (!status.signedIn) return setDialog("signin");
    if (!status.subscription) return setDialog("subscribe");
    if (!status.covered) return setDialog("upgrade");
    if (status.subscription.remainingCredits <= 0 && !status.unlocked) return setDialog("nocredits");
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
      else if (code === "TIER_REQUIRED") setDialog("upgrade");
      else if (code === "NO_CREDITS") setDialog("nocredits");
      else {
        setDialog(null);
        toast.error(message);
      }
    } finally {
      setLoading(false);
    }
  };

  const credits = status.signedIn && status.subscription ? status.subscription : null;
  const creditsLine = credits && (
    <p className="mt-3 text-center text-xs text-muted">
      {credits.planName} · <span className="text-ivory/90">{credits.remainingCredits}</span> of {credits.totalCredits} unlocks left · expires{" "}
      {formatDate(credits.currentPeriodEnd)}
    </p>
  );
  const scrollToPanel = () => panelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  // Phone action bar: the one next step for this profile, always in thumb reach. The server
  // still decides everything (unlocks.unlock enforces tier, credits and consent).
  const bar = contact
    ? { label: "View contact", onClick: scrollToPanel, icon: <Unlock /> }
    : !status.contactAvailable
      ? null
      : lockedUnlock
        ? { label: status.subscription ? "Upgrade" : "Renew", onClick: () => setDialog(status.subscription ? "upgrade" : "subscribe"), icon: <Gem /> }
        : { label: "Unlock", onClick: start, icon: <Unlock /> };

  return (
    <>
      {bar && !panelVisible && dialog === null && typeof document !== "undefined" && createPortal(
        // Portaled: an animated (transformed) ancestor would otherwise break `position: fixed`.
        <div className="fixed inset-x-3 bottom-above-nav z-30 mb-2 animate-sheet-up md:hidden">
          <div className="mx-auto flex max-w-md items-center gap-3 rounded-[1.4rem] border border-gold/20 bg-plum-2/95 p-2 pl-4 shadow-lift">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{contact ? "Contact unlocked" : `${profileName}'s contact`}</p>
              <p className="truncate text-xs text-muted">
                {credits ? `${credits.remainingCredits} of ${credits.totalCredits} unlocks left` : status.signedIn ? "Membership required" : "Sign in to unlock"}
              </p>
            </div>
            <Button className="shrink-0" onClick={bar.onClick}>
              {bar.icon} {bar.label}
            </Button>
          </div>
        </div>,
        document.body,
      )}
      <div
        ref={panelRef}
        id="unlock"
        className="hairline-gold relative scroll-mt-28 overflow-hidden rounded-[1.5rem] bg-gradient-to-br from-plum-2 via-plum to-midnight-2 shadow-[var(--shadow-card)]"
      >
        <div className="pointer-events-none absolute -right-14 -top-14 size-44 rounded-full bg-rose/15 blur-3xl" aria-hidden />
        {contact ? (
          <div className="relative p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-2 text-sm font-medium text-success"><Unlock className="size-4" /> Contact unlocked{status.signedIn && status.unlockedAt ? ` · ${formatDate(status.unlockedAt)}` : ""}</div>
            <ContactDetails contact={contact} name={profileName} />
            {creditsLine}
          </div>
        ) : !status.contactAvailable ? (
          <div className="relative p-5 sm:p-6">
            <div className="flex items-center gap-2 font-medium"><Lock className="size-4 text-muted" /> Contact not available</div>
            <p className="mt-2 text-sm text-muted">{profileName} isn&apos;t sharing contact details right now. You can still save this profile to your favorites.</p>
          </div>
        ) : lockedUnlock ? (
          <div className="relative p-5 sm:p-6">
            <div className="flex items-start gap-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gold/15 text-gold ring-1 ring-gold/30"><Unlock className="size-5" /></span>
              <div>
                <h2 className="font-semibold">You unlocked this contact{status.unlockedAt ? ` on ${formatDate(status.unlockedAt)}` : ""}</h2>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  {status.subscription
                    ? `Your current membership doesn't include ${TIER_LABEL[category]} profiles. Upgrade to see the details again — no extra credit needed.`
                    : "Your membership has ended. Renew to see the details again — no extra credit needed."}
                </p>
              </div>
            </div>
            <Button size="lg" className="mt-5 w-full" onClick={() => setDialog(status.subscription ? "upgrade" : "subscribe")}>
              <Gem /> {status.subscription ? "Upgrade membership" : "Renew membership"}
            </Button>
            {creditsLine}
          </div>
        ) : (
          <div className="relative p-5 sm:p-6">
            <div className="flex items-start gap-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gold/15 text-gold ring-1 ring-gold/30"><Lock className="size-5" /></span>
              <div>
                <h2 className="font-display text-xl">Contact details are private</h2>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  Unlocking needs a <span className="text-ivory">{TIER_LABEL[category]}</span> membership or higher and uses{" "}
                  <span className="text-ivory">one contact unlock</span>. Reopening a profile you&apos;ve unlocked never costs another.
                </p>
              </div>
            </div>
            <div className="mt-5 divide-y divide-line rounded-2xl bg-midnight/50 ring-1 ring-line" aria-hidden>
              <div className="flex items-center gap-3 px-4 py-3 text-sm text-muted"><Phone className="size-4 text-gold/70" /> <span className="tracking-widest blur-[3px] select-none">+251 9•• ••• •••</span><Lock className="ml-auto size-3.5" /></div>
              <div className="flex items-center gap-3 px-4 py-3 text-sm text-muted"><MessageCircle className="size-4 text-gold/70" /> <span className="blur-[3px] select-none">WhatsApp •••••</span><Lock className="ml-auto size-3.5" /></div>
            </div>
            <Button size="lg" className="mt-5 w-full" onClick={start}>
              <Unlock /> Unlock contact
            </Button>
            {creditsLine}
          </div>
        )}
      </div>

      {/* Not signed in */}
      <Dialog open={dialog === "signin"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent title="Sign in to unlock" description="Create a free account or sign in. You'll need an active membership to reveal contact details.">
          <div className="flex flex-col gap-2">
            <Button asChild size="lg"><Link href={`/register?next=${encodeURIComponent(pathname)}`}>Create free account</Link></Button>
            <Button asChild size="lg" variant="secondary"><Link href={`/login?next=${encodeURIComponent(pathname)}`}>I already have an account</Link></Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* No membership */}
      <Dialog open={dialog === "subscribe"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent title="A membership is required" description={`${profileName} is a ${TIER_LABEL[category]} profile. Choose a membership that includes it.`} className="sm:max-w-3xl">
          <PlansInDialog next={pathname} category={category} />
        </DialogContent>
      </Dialog>

      {/* Membership doesn't cover this category */}
      <Dialog open={dialog === "upgrade"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent title={`Upgrade to unlock ${TIER_LABEL[category]} profiles`} description={`Your ${status.signedIn && status.subscription ? status.subscription.planName : ""} membership doesn't include ${TIER_LABEL[category]} profiles. Higher memberships include every category below them.`} className="sm:max-w-3xl">
          <PlansInDialog next={pathname} category={category} />
        </DialogContent>
      </Dialog>

      {/* No credits */}
      <Dialog open={dialog === "nocredits"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent title="You've used all your unlocks" description="Every contact unlock in your membership is used. Renew or upgrade to keep connecting — profiles you already unlocked stay available.">
          {status.signedIn && status.subscription && (
            <div className="mb-5 rounded-2xl bg-midnight/50 p-4 text-sm ring-1 ring-line">
              <div className="flex justify-between"><span className="text-muted">Membership</span><span>{status.subscription.planName}</span></div>
              <div className="mt-1 flex justify-between"><span className="text-muted">Unlocks left</span><span>0 of {status.subscription.totalCredits}</span></div>
              <div className="mt-1 flex justify-between"><span className="text-muted">Expires</span><span>{formatDate(status.subscription.currentPeriodEnd)}</span></div>
            </div>
          )}
          <Button asChild size="lg" className="w-full"><Link href="/plans"><Gem /> Renew or upgrade</Link></Button>
        </DialogContent>
      </Dialog>

      {/* Confirm */}
      <Dialog open={dialog === "confirm"} onOpenChange={(o) => !o && !loading && setDialog(null)}>
        <DialogContent title={`Unlock ${profileName}'s contact?`} description={status.signedIn && status.unlocked ? "You've unlocked this profile before, so this is free." : "This uses one contact unlock. Reopening this profile later is always free."}>
          {status.signedIn && status.subscription && !status.unlocked && (
            <div className="flex items-center justify-between rounded-2xl bg-midnight/50 p-4 ring-1 ring-gold/20">
              <span className="text-sm text-muted">Unlocks left afterwards</span>
              <span className="text-gradient-gold font-display text-3xl">
                {status.subscription.remainingCredits - 1}
                <span className="text-sm text-muted"> / {status.subscription.totalCredits}</span>
              </span>
            </div>
          )}
          <p className="mt-4 flex gap-2 text-xs text-muted"><ShieldCheck className="size-4 shrink-0 text-success" /> Please be respectful. Contacts are shared with consent and misuse can lead to account suspension.</p>
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={() => setDialog(null)} disabled={loading}>Cancel</Button>
            <Button onClick={confirm} loading={loading}><Unlock /> {status.signedIn && status.unlocked ? "Show contact" : "Use 1 unlock"}</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Success */}
      <Dialog open={dialog === "success"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent title="Contact unlocked" description={`You can now reach ${profileName} directly.`}>
          <div className="mx-auto mb-5 grid size-16 animate-fade-up place-items-center rounded-full bg-success/15 text-success ring-8 ring-success/5">
            <Check className="size-8" />
          </div>
          {revealed && <ContactDetails contact={revealed.contact} name={profileName} />}
          {revealed && <p className="mt-4 text-center text-sm text-muted">{revealed.remaining} contact unlock{revealed.remaining === 1 ? "" : "s"} remaining</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Memberships that include `category` (the server enforces the same rule on purchase and unlock). */
function PlansInDialog({ next, category }: { next: string; category: MembershipTier }) {
  const plans = useQuery(api.plans.listActive, {});
  if (!plans) return <Skeleton className="h-48" />;
  const fitting = plans.filter((p) => p.accessibleCategories.includes(category));
  return (
    <>
      <div className={cn("grid gap-5 pt-3", fitting.length >= 3 ? "sm:grid-cols-3" : fitting.length === 2 ? "sm:grid-cols-2" : "")}>
        {fitting.map((p) => (
          <PlanCard
            key={p._id}
            plan={p}
            compact
            action={
              <Button asChild size="sm" variant={planButtonVariant(p.tier)} className="w-full">
                <Link href={`/checkout?plan=${encodeURIComponent(p.code)}&next=${encodeURIComponent(next)}`}>Choose {p.name}</Link>
              </Button>
            }
          />
        ))}
      </div>
      <Button asChild variant="link" className="mt-4"><Link href="/plans">Compare all memberships →</Link></Button>
    </>
  );
}