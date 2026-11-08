import { BadgeCheck, Lock, Phone } from "lucide-react";
import Link from "next/link";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { TierBadge } from "@/components/profile/tier-badge";
import { Button } from "@/components/ui/button";
import type { PublicProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Home page sample card: a locked, blurred photo with an "Unlock Profile"
 * prompt, and an info panel below. Both actions lead to the membership plans.
 */
export function LockedProfileCard({
  profile,
  priority,
  className,
}: {
  profile: PublicProfile;
  priority?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden rounded-[1.25rem] bg-plum ring-1 ring-ivory/10 shadow-[var(--shadow-card)] transition duration-300 hover:-translate-y-1 hover:ring-gold/40",
        className,
      )}
    >
      <div className="relative">
        <ProfilePhoto
          src={profile.photoUrls[0]}
          name={profile.displayName}
          sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
          priority={priority}
          className="aspect-[3/4] w-full"
        />
        {/* Extra lock veil on top of the server-blurred photo. */}
        <div className="absolute inset-0 bg-black/35 backdrop-blur-md" aria-hidden />
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 px-3 text-center sm:gap-3">
          <Lock className="size-6 text-gold sm:size-7" aria-hidden />
          <p className="text-[11px] leading-snug text-ivory/85 sm:text-sm">Subscribe to view full profile &amp; photos</p>
          <Button asChild variant="gold" size="sm" className="rounded-lg px-3 text-xs font-semibold sm:px-4 sm:text-sm">
            <Link href="/plans">Unlock Profile</Link>
          </Button>
        </div>
        <div className="absolute left-2 top-2 sm:left-2.5 sm:top-2.5">
          <TierBadge tier={profile.category} />
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3 sm:gap-2.5 sm:p-4">
        <div className="flex items-center gap-1.5">
          <h3 className="truncate font-display text-base leading-tight sm:text-lg">{profile.displayName}</h3>
          {profile.verified && <BadgeCheck className="size-4 shrink-0 fill-success/20 text-success" aria-label="Verified" />}
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap gap-1">
            {profile.interests.slice(0, 2).map((tag, n) => (
              <span
                key={tag}
                className={cn(
                  "max-w-full truncate rounded-md bg-success/10 px-1.5 py-0.5 text-[10px] text-success ring-1 ring-success/25 sm:text-[11px]",
                  n > 0 && "hidden sm:inline-block",
                )}
              >
                {tag}
              </span>
            ))}
          </div>
          <span className="shrink-0 text-xs text-muted">Age {profile.age}</span>
        </div>
        <Button asChild variant="outline" size="sm" className="mt-auto w-full rounded-lg">
          <Link href="/plans"><Phone /> Contact</Link>
        </Button>
      </div>
    </div>
  );
}

export function LockedProfileCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-[1.25rem] ring-1 ring-ivory/5">
      <div className="shimmer aspect-[3/4]" />
      <div className="shimmer h-28 opacity-60" />
    </div>
  );
}
