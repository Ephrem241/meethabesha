"use client";

import { useQuery } from "convex/react";
import { ChevronRight, Unlock } from "lucide-react";
import Link from "next/link";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { formatDate } from "@/lib/utils";

export default function UnlockedPage() {
  const rows = useQuery(api.unlocks.myUnlocks, {});
  return (
    <>
      <PageHeader eyebrow="Contacts" title="Unlocked profiles" description="Reopen any of these at no extra cost." />
      {rows === undefined ? <Skeleton className="h-60" /> : rows.length === 0 ? (
        <EmptyState icon={<Unlock />} title="Nothing unlocked yet" description="When you unlock someone's contact, they'll appear here for easy access." action={<Button asChild><Link href="/discover">Discover profiles</Link></Button>} />
      ) : (
        <ul className="surface divide-y divide-line overflow-hidden">
          {rows.map((r) => (
            <li key={r._id}>
              {r.available ? (
                <Link href={`/profiles/${r.profileId}`} className="flex items-center gap-4 p-4 transition hover:bg-ivory/[0.03]">
                  <ProfilePhoto src={r.photoUrl} name={r.displayName} sizes="56px" className="size-14 shrink-0 rounded-2xl" monogramClassName="text-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{r.displayName}</div>
                    <div className="text-xs text-muted">{r.city} · unlocked {formatDate(r.unlockedAt)}</div>
                  </div>
                  <ChevronRight className="size-5 text-muted" />
                </Link>
              ) : (
                <div className="flex items-center gap-4 p-4 opacity-60">
                  <div className="size-14 shrink-0 rounded-2xl bg-ivory/5" />
                  <div>
                    <div className="font-medium">{r.displayName}</div>
                    <div className="text-xs text-muted">Unlocked {formatDate(r.unlockedAt)} · this profile has been removed or hidden</div>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
