import { BadgeCheck, MapPin } from "lucide-react";
import Link from "next/link";
import type { PublicProfile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { FavoriteButton } from "./favorite-button";
import { ProfilePhoto } from "./profile-photo";
import { TierBadge } from "./tier-badge";

export function ProfileCard({
  profile,
  isFavorite,
  priority,
  className,
  originalUrl,
}: {
  profile: PublicProfile;
  isFavorite: boolean;
  priority?: boolean;
  className?: string;
  /** Signed original photo, when the viewer's membership covers this profile. */
  originalUrl?: string | null;
}) {
  return (
    <Link
      href={`/profiles/${profile._id}`}
      className={cn("group relative block overflow-hidden rounded-[1.4rem] bg-plum ring-1 ring-line shadow-[var(--shadow-card)] transition duration-300 hover:-translate-y-0.5 hover:ring-ivory/20", className)}
    >
      <ProfilePhoto
        src={originalUrl ?? profile.photoUrls[0]}
        unoptimized={!!originalUrl}
        name={profile.displayName}
        sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
        priority={priority}
        className="aspect-[3/4] w-full transition duration-500 group-hover:scale-[1.03]"
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
      <div className="absolute right-2.5 top-2.5">
        <FavoriteButton profileId={profile._id} isFavorite={isFavorite} />
      </div>
      <div className="absolute left-2.5 top-2.5 flex flex-col items-start gap-1">
        <TierBadge tier={profile.category} />
        {profile.featured && (
          <span className="rounded-full bg-ivory/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-midnight">Free preview</span>
        )}
      </div>
      <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4">
        <div className="flex items-center gap-1.5">
          <h3 className="truncate font-display text-lg leading-tight sm:text-xl">
            {profile.displayName}, <span className="font-sans font-light">{profile.age}</span>
          </h3>
          {profile.verified && <BadgeCheck className="size-[18px] shrink-0 fill-success/20 text-success" aria-label="Verified" />}
        </div>
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-ivory/75 sm:text-sm">
          <MapPin className="size-3.5 shrink-0" /> {profile.city}
        </p>
        {profile.interests.length > 0 && (
          <div className="mt-2 hidden flex-wrap gap-1 sm:flex">
            {profile.interests.slice(0, 3).map((i) => (
              <span key={i} className="rounded-full bg-ivory/12 px-2 py-0.5 text-[11px] text-ivory/85 backdrop-blur">{i}</span>
            ))}
          </div>
        )}
      </div>
    </Link>
  );
}

export function ProfileCardSkeleton() {
  return <div className="aspect-[3/4] animate-pulse rounded-[1.4rem] bg-ivory/[0.06]" />;
}
