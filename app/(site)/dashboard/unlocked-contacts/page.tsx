"use client";

import { useQuery } from "@/lib/rpc/react";
import { ChevronRight, Gem, Lock, Unlock } from "lucide-react";
import Link from "next/link";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { TierBadge } from "@/components/profile/tier-badge";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { TIER_LABEL } from "@/convex/lib/tiers";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";
import { useViewer } from "@/hooks/use-viewer";
import { formatDate } from "@/lib/utils";
import { ContactDetails } from "@/components/profile/contact-details";

export default function UnlockedContactsPage() {
  const { viewer } = useViewer();
  const rows = useQuery(api.unlocks.myUnlocks, {});
  const originals = useAuthorizedPhotos((rows ?? []).map((r) => r.profileId));
  const hasSub = !!viewer?.subscription || !!viewer?.isStaff;
  return (
    <>
      <PageHeader
        eyebrow="Contacts"
        title="Unlocked contacts"
        description="Every profile you've unlocked. Reopening them never costs another unlock while your membership includes them."
      />
      {rows === undefined ? <Skeleton className="h-60" /> : rows.length === 0 ? (
        <EmptyState
          icon={<Unlock />}
          title="Nothing unlocked yet"
          description="When you unlock someone's contact, they'll appear here for easy access."
          action={<Button asChild><Link href={hasSub ? "/profiles" : "/plans"}>{hasSub ? "Discover profiles" : "See memberships"}</Link></Button>}
        />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r._id} className="surface overflow-hidden">
              <div className="flex items-center gap-4 p-4">
                <ProfilePhoto src={originals[r.profileId]?.[0] ?? r.photoUrl} unoptimized={!!originals[r.profileId]?.[0]} name={r.displayName} sizes="56px" className="size-14 shrink-0 rounded-2xl" monogramClassName="text-xl" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">{r.displayName}</span>
                    <TierBadge tier={r.category} />
                  </div>
                  <div className="text-xs text-muted">
                    {r.city ? `${r.city} · ` : ""}unlocked {formatDate(r.unlockedAt)}
                    {r.membershipTierAtUnlock ? ` with ${TIER_LABEL[r.membershipTierAtUnlock]}` : ""}
                  </div>
                </div>
                {r.available && !r.locked && (
                  <Link href={`/profiles/${r.profileId}`} aria-label={`Open ${r.displayName}`} className="rounded-full p-2 text-muted hover:bg-ivory/5 hover:text-ivory">
                    <ChevronRight className="size-5" />
                  </Link>
                )}
              </div>
              <div className="border-t border-line bg-midnight/30 p-4">
                {r.contact ? (
                  <ContactDetails contact={r.contact} name={r.displayName} />
                ) : r.locked === "unavailable" ? (
                  <p className="text-sm text-muted">This profile has been removed or hidden, so its contact details are no longer shared.</p>
                ) : r.locked === "expired" ? (
                  <LockedRow text="Your membership has ended. Renew to see this contact again — no extra unlock needed." cta="Renew membership" />
                ) : r.locked === "tier" ? (
                  <LockedRow
                    text={`Your current membership doesn't include ${r.category ? TIER_LABEL[r.category] : "this"} profiles. Upgrade to see this contact again — no extra unlock needed.`}
                    cta="Upgrade membership"
                  />
                ) : (
                  <p className="text-sm text-muted">This person isn&apos;t sharing contact details right now.</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function LockedRow({ text, cta }: { text: string; cta: string }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex gap-2 text-sm text-muted"><Lock className="mt-0.5 size-4 shrink-0 text-gold" /> {text}</p>
      <Button asChild size="sm" className="shrink-0"><Link href="/plans"><Gem /> {cta}</Link></Button>
    </div>
  );
}
