"use client";

import { useQuery } from "@/lib/rpc/react";
import { ArrowRight, EyeOff, Users } from "lucide-react";
import Link from "next/link";
import { LockedProfileCard, LockedProfileCardSkeleton } from "@/components/home/locked-profile-card";
import { ProfileCard } from "@/components/profile/profile-card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";
import { useViewer } from "@/hooks/use-viewer";

export function FeaturedProfiles() {
  // The six home page profiles (the same ones as the hero cover). Active subscribers (and staff) see clickable cards with full photos;
  // visitors and free accounts see locked previews prompting membership.
  const profiles = useQuery(api.profiles.homeSamples, {});
  const { viewer, isLoading: viewerLoading, isAuthenticated } = useViewer();
  const canBrowse = !viewerLoading && (!!viewer?.subscription || !!viewer?.isStaff);
  const favs = useQuery(api.favorites.myIds, canBrowse ? {} : "skip");
  const favSet = new Set<string>(favs ?? []);
  const originals = useAuthorizedPhotos(canBrowse && profiles ? profiles.map((p) => p._id) : []);

  if (profiles === undefined || (isAuthenticated && viewerLoading)) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">
        {Array.from({ length: 6 }).map((_, i) => <LockedProfileCardSkeleton key={i} />)}
      </div>
    );
  }
  if (profiles.length === 0) {
    return (
      <EmptyState
        icon={<Users />}
        title="New profiles are on their way"
        description="Our team is verifying the first profiles right now. Create a free account and you'll be ready when they go live."
        action={<Button asChild><Link href="/register">Create free account</Link></Button>}
      />
    );
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">
        {profiles.map((p, i) =>
          canBrowse ? (
            <ProfileCard key={p._id} profile={p} originalUrl={originals[p._id]?.[0]} isFavorite={favSet.has(p._id)} priority={i < 2} />
          ) : (
            <LockedProfileCard key={p._id} profile={p} priority={i < 2} veil={false} />
          ),
        )}
      </div>
      {canBrowse ? (
        <>
          <p className="mx-auto mt-6 max-w-xl text-center text-xs text-muted">
            Your membership opens full photos, profile details, concierge chat and contact unlocks for covered profiles.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/profiles">Browse profiles <ArrowRight /></Link>
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mx-auto mt-6 flex max-w-xl items-center justify-center gap-2 text-center text-xs text-muted">
            <EyeOff className="size-3.5 shrink-0 text-gold" />
            Faces are blurred in previews. Memberships show full photos, open more profiles and add contact unlocks.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/plans">See memberships <ArrowRight /></Link>
            </Button>
            <Button asChild variant="secondary" size="lg">
              <Link href="/profiles">Discover preview</Link>
            </Button>
          </div>
        </>
      )}
    </>
  );
}
