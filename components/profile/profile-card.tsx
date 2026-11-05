import { BadgeCheck, MapPin } from "lucide-react";
import Link from "next/link";
import type { PublicProfile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { BlurBadge } from "./blur-badge";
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
  // The server decides which image we get; this only labels the blurred preview.
  const blurred = !originalUrl && profile.photoUrls.length > 0;
  return (
    <Link
      href={`/profiles/${profile._id}`}
      className={cn(
        "group relative block overflow-hidden rounded-[1.25rem] bg-plum ring-1 ring-ivory/10 shadow-[var(--shadow-card)] transition duration-500 ease-out",
        "hover:-translate-y-1 hover:shadow-[var(--shadow-lift)] hover:ring-gold/40 focus-visible:ring-gold/60",
        className,
      )}
    >
      <ProfilePhoto
        src={originalUrl ?? profile.photoUrls[0]}
        unoptimized={!!originalUrl}
        name={profile.displayName}
        sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
        priority={priority}
        className="aspect-[3/4] w-full transition duration-700 ease-out group-hover:scale-[1.05]"
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/55 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-3/4 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />
      <div className="absolute right-2.5 top-2.5">
        <FavoriteButton profileId={profile._id} isFavorite={isFavorite} />
      </div>
      <div className="absolute left-2.5 top-2.5 flex flex-col items-start gap-1">
        <TierBadge tier={profile.category} />
        {profile.featured && (
          <span className="rounded-full bg-rose/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-ivory">Free preview</span>
        )}
      </div>
      <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4">
        {blurred && <BlurBadge className="mb-2" />}
        <div className="flex items-center gap-1.5">
          <h3 className="truncate font-display text-lg leading-tight sm:text-[1.35rem]">
            {profile.displayName}<span className="font-sans font-light text-ivory/85">, {profile.age}</span>
          </h3>
          {profile.verified && <BadgeCheck className="size-[18px] shrink-0 fill-success/20 text-success" aria-label="Verified" />}
        </div>
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-ivory/70 sm:text-sm">
          <MapPin className="size-3.5 shrink-0 text-gold" /> {profile.city}
        </p>
        {profile.interests.length > 0 && (
          <div className="mt-2.5 hidden flex-wrap gap-1 sm:flex">
            {profile.interests.slice(0, 3).map((i) => (
              <span key={i} className="rounded-full bg-ivory/10 px-2 py-0.5 text-[11px] text-ivory/85 ring-1 ring-ivory/10 backdrop-blur">{i}</span>
            ))}
          </div>
        )}
      </div>
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-6 bottom-0 h-px scale-x-0 bg-gradient-to-r from-transparent via-gold to-transparent transition-transform duration-500 group-hover:scale-x-100"
      />
    </Link>
  );
}

export function ProfileCardSkeleton() {
  return <div className="shimmer aspect-[3/4] rounded-[1.25rem] ring-1 ring-ivory/5" />;
}
