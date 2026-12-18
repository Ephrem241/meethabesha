"use client";

import { useQuery } from "@/lib/rpc/react";
import { ArrowUpCircle, CalendarClock, Check, Gem, Lock, RefreshCcw } from "lucide-react";
import Link from "next/link";
import { TierBadge } from "@/components/profile/tier-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { MEMBERSHIP_TIERS, TIER_LABEL, tierRank, type MembershipTier } from "@/convex/lib/tiers";
import { cn, formatDate } from "@/lib/utils";

export type MembershipSummary = {
  planName: string;
  tier: MembershipTier | null;
  accessibleCategories: MembershipTier[];
  totalCredits: number;
  usedCredits: number;
  remainingCredits: number;
  currentPeriodEnd: number;
};

const DAY = 24 * 60 * 60 * 1000;

/** Background tint of the membership pass, by tier. */
const PASS: Record<MembershipTier, string> = {
  VIP: "from-plum-2 via-plum to-midnight-2",
  VVIP: "from-[#3a2a1c] via-plum to-midnight-2",
  SUPER_VVIP: "from-[#3d1a32] via-[#2a1a2e] to-midnight-2",
};

/** Current membership: level, categories, allowance, expiry, plus renew / upgrade options. */
export function MembershipCard({ membership }: { membership: MembershipSummary | null }) {
  const plans = useQuery(api.plans.listActive, {});

  if (!membership) {
    return (
      <Card className="hairline-gold relative overflow-hidden">
        <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-rose/20 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gold/15 text-gold ring-1 ring-gold/30"><Gem className="size-5" /></span>
            <div>
              <h2 className="font-display text-2xl">No active membership</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">Become a member to browse more profiles and unlock the contact details of people you&apos;d like to meet.</p>
            </div>
          </div>
          <Button asChild className="shrink-0"><Link href="/plans"><Gem /> View memberships</Link></Button>
        </div>
      </Card>
    );
  }

  const m = membership;
  const included = new Set(m.accessibleCategories);
  const pct = m.totalCredits ? Math.round((m.usedCredits / m.totalCredits) * 100) : 0;
  const daysLeft = Math.max(0, Math.ceil((m.currentPeriodEnd - Date.now()) / DAY));
  const same = plans?.find((p) => p.tier === m.tier);
  const upgrades = (plans ?? []).filter((p) => p.tier && m.tier && tierRank(p.tier) > tierRank(m.tier));

  return (
    <Card className="hairline-gold relative overflow-hidden">
      <div className={cn("pointer-events-none absolute inset-0 bg-gradient-to-br", PASS[m.tier ?? "VIP"])} aria-hidden />
      <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-rose/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-20 left-10 size-48 rounded-full bg-gold/10 blur-3xl" />
      <div className="relative">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="eyebrow">Current membership</p>
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-3xl sm:text-4xl">{m.planName}</h2>
              <TierBadge tier={m.tier} size="md" />
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
              <CalendarClock className="size-4" /> Expires {formatDate(m.currentPeriodEnd)} · {daysLeft} day{daysLeft === 1 ? "" : "s"} left
            </p>
          </div>
          <div className="rounded-2xl bg-midnight/50 px-5 py-3 text-left ring-1 ring-gold/20 sm:text-right">
            <div className="font-display text-4xl"><span className="text-gradient-gold">{m.remainingCredits}</span><span className="text-lg text-muted"> / {m.totalCredits}</span></div>
            <p className="text-xs text-muted">contact unlocks left</p>
          </div>
        </div>

        <div className="mt-6">
          <div className="h-2 overflow-hidden rounded-full bg-ivory/8" role="progressbar" aria-valuenow={m.usedCredits} aria-valuemin={0} aria-valuemax={m.totalCredits} aria-label="Contact unlocks used">
            <div className="h-full rounded-full bg-gradient-to-r from-rose via-gold to-gold-soft" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-2 flex justify-between text-xs text-muted">
            <span>{m.usedCredits} used</span>
            <span>{m.remainingCredits} remaining</span>
            <span>{m.totalCredits} total</span>
          </div>
        </div>

        <div className="mt-6">
          <p className="eyebrow">Profile categories</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {MEMBERSHIP_TIERS.map((c) => (
              <li
                key={c}
                className={included.has(c) ? "inline-flex items-center gap-1.5 rounded-full bg-success/10 px-3 py-1 text-sm text-ivory ring-1 ring-success/30" : "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm text-muted ring-1 ring-line"}
              >
                {included.has(c) ? <Check className="size-3.5 text-success" /> : <Lock className="size-3.5" />} {TIER_LABEL[c]}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-6 flex flex-wrap gap-2 border-t border-line pt-5">
          {same && (
            <Button asChild size="sm" variant="secondary">
              <Link href={`/checkout?plan=${encodeURIComponent(same.code)}`}><RefreshCcw /> Renew {same.name}</Link>
            </Button>
          )}
          {upgrades.map((p) => (
            <Button key={p._id} asChild size="sm" variant={p.isPopular ? "primary" : "secondary"}>
              <Link href={`/checkout?plan=${encodeURIComponent(p.code)}`}><ArrowUpCircle /> Upgrade to {p.name}</Link>
            </Button>
          ))}
        </div>
      </div>
    </Card>
  );
}
