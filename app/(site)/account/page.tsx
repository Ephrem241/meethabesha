"use client";

import { useQuery } from "convex/react";
import { ArrowRight, Gem, Heart, Unlock } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, PageHeader, Stat } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { useViewer } from "@/hooks/use-viewer";
import { formatDate } from "@/lib/utils";

export default function AccountOverview() {
  const { viewer } = useViewer();
  const unlocks = useQuery(api.unlocks.myUnlocks, {});
  const favs = useQuery(api.favorites.myIds, {});
  if (!viewer) return null;
  const sub = viewer.subscription;
  return (
    <>
      <PageHeader eyebrow="My account" title={`Hello${viewer.name ? `, ${viewer.name.split(" ")[0]}` : ""}`} description={`Member since ${formatDate(viewer.createdAt)}`} />
      <Card className="relative overflow-hidden">
        <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-rose/20 blur-3xl" />
        {sub ? (
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs uppercase tracking-widest text-gold">Active plan</p>
              <h2 className="mt-1 font-display text-3xl">{sub.planName}</h2>
              <p className="mt-1 text-sm text-muted">Renews / ends {formatDate(sub.currentPeriodEnd)}</p>
            </div>
            <div className="text-left sm:text-right">
              <div className="font-display text-4xl">{sub.remainingCredits}<span className="text-lg text-muted"> / {sub.totalCredits}</span></div>
              <p className="text-sm text-muted">contact credits left</p>
            </div>
          </div>
        ) : (
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-2xl">No active plan</h2>
              <p className="mt-1 text-sm text-muted">Subscribe to unlock the contact details of people you&apos;d like to meet.</p>
            </div>
            <Button asChild><Link href="/plans"><Gem /> View plans</Link></Button>
          </div>
        )}
      </Card>
      <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-5">
        <Link href="/account/unlocked"><Stat label="Unlocked" value={unlocks?.length ?? "—"} icon={<Unlock />} /></Link>
        <Link href="/account/favorites"><Stat label="Favorites" value={favs?.length ?? "—"} icon={<Heart />} /></Link>
      </div>
      <div className="mt-8">
        <Button asChild variant="secondary"><Link href="/discover">Continue discovering <ArrowRight /></Link></Button>
      </div>
    </>
  );
}
