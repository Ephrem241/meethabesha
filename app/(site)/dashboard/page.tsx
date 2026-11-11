"use client";

import { useQuery } from "convex/react";
import { Heart, Unlock } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHeader, Stat } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { useViewer } from "@/hooks/use-viewer";
import { formatDate } from "@/lib/utils";
import { MembershipCard } from "./membership-card";

export default function DashboardOverview() {
  const { viewer } = useViewer();
  const unlocks = useQuery(api.unlocks.myUnlocks, {});
  const favs = useQuery(api.favorites.myIds, {});
  if (!viewer) return null;
  const sub = viewer.subscription;
  return (
    <>
      <PageHeader eyebrow="Dashboard" title={`Hello${viewer.name ? `, ${viewer.name.split(" ")[0]}` : ""}`} description={`Member since ${formatDate(viewer.createdAt)}`} />
      <MembershipCard
        membership={
          sub
            ? {
                planName: sub.planName,
                tier: sub.tier,
                accessibleCategories: sub.accessibleCategories,
                totalCredits: sub.totalCredits,
                usedCredits: sub.usedCredits,
                remainingCredits: sub.remainingCredits,
                currentPeriodEnd: sub.currentPeriodEnd,
              }
            : null
        }
      />
      <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-5">
        <Link href="/dashboard/unlocked-contacts"><Stat label="Unlocked contacts" value={unlocks?.length ?? "—"} icon={<Unlock />} /></Link>
        <Link href="/dashboard/favorites"><Stat label="Favorites" value={favs?.length ?? "—"} icon={<Heart />} /></Link>
      </div>
      <div className="mt-8 flex flex-wrap gap-2">
        <Button asChild><Link href="/profiles">Discover profiles</Link></Button>
        <Button asChild variant="outline"><Link href="/dashboard/inquiries">Concierge chat</Link></Button>
        <Button asChild variant="outline"><Link href="/assistant">AI matchmaker</Link></Button>
        <Button asChild variant="ghost"><Link href="/dashboard/subscription">Membership &amp; payments</Link></Button>
      </div>
    </>
  );
}
