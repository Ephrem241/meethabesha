"use client";

import { useQuery } from "@/lib/rpc/react";
import { Heart } from "lucide-react";
import Link from "next/link";
import { ProfileCard, ProfileCardSkeleton } from "@/components/profile/profile-card";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";

export default function FavoritesPage() {
  const rows = useQuery(api.favorites.mine, {});
  const originals = useAuthorizedPhotos((rows ?? []).map((p) => p._id));
  return (
    <>
      <PageHeader eyebrow="Saved" title="Favorites" />
      {rows === undefined ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">{[0, 1, 2].map((i) => <ProfileCardSkeleton key={i} />)}</div>
      ) : rows.length === 0 ? (
        <EmptyState icon={<Heart />} title="No favorites yet" description="Tap the heart on any profile to save it here." action={<Button asChild><Link href="/profiles">Discover profiles</Link></Button>} />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">
          {rows.map((p) => <ProfileCard key={p._id} profile={p} isFavorite originalUrl={originals[p._id]?.[0]} />)}
        </div>
      )}
    </>
  );
}
