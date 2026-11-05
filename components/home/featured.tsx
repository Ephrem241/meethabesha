"use client";

import { useQuery } from "convex/react";
import { ArrowRight, EyeOff, Users } from "lucide-react";
import Link from "next/link";
import { ProfileCard, ProfileCardSkeleton } from "@/components/profile/profile-card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";

export function FeaturedProfiles() {
  // The free sample profiles (at most 4); everything else needs a plan.
  const profiles = useQuery(api.profiles.featured, { limit: 4 });
  const favs = useQuery(api.favorites.myIds, {});
  const favSet = new Set(favs ?? []);
  // Members whose tier covers a sample see its full photo; everyone else the blurred preview.
  const originals = useAuthorizedPhotos((profiles ?? []).map((p) => p._id));
  if (profiles === undefined) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => <ProfileCardSkeleton key={i} />)}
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
      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {profiles.map((p, i) => (
          <ProfileCard key={p._id} profile={p} isFavorite={favSet.has(p._id)} priority={i < 2} originalUrl={originals[p._id]?.[0]} />
        ))}
      </div>
      <p className="mx-auto mt-6 flex max-w-xl items-center justify-center gap-2 text-center text-xs text-muted">
        <EyeOff className="size-3.5 shrink-0 text-gold" />
        Faces are blurred in free previews. Members see full photos of every profile their membership includes.
      </p>
      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
        <Button asChild size="lg">
          <Link href="/plans">See memberships <ArrowRight /></Link>
        </Button>
        <Button asChild variant="secondary" size="lg">
          <Link href="/profiles">Go to discovery</Link>
        </Button>
      </div>
    </>
  );
}
