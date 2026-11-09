"use client";

import { BadgeCheck, MapPin } from "lucide-react";
import Link from "next/link";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { TierBadge } from "@/components/profile/tier-badge";
import type { PublicProfile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useTelegram } from "./telegram-provider";

/**
 * Grid card for a profile. Shows the server-made face-blurred preview, or the
 * unblurred original (`originalUrl`, from useAuthorizedPhotos) when the
 * viewer's membership covers the profile, same as the website.
 */
export function TgProfileTile({
  profile,
  reason,
  priority,
  className,
  originalUrl,
}: {
  profile: PublicProfile;
  reason?: string;
  priority?: boolean;
  className?: string;
  originalUrl?: string | null;
}) {
  const { haptic } = useTelegram();
  return (
    <Link
      href={`/tg/profile/${profile._id}`}
      onClick={() => haptic("light")}
      className={cn("group block overflow-hidden rounded-[1.4rem] bg-tg-surface shadow-tg ring-1 ring-tg-line transition active:scale-[0.98]", className)}
    >
      <div className="relative aspect-[3/4]">
        <ProfilePhoto src={originalUrl ?? profile.photoUrls[0]} unoptimized={!!originalUrl} name={profile.displayName} sizes="(max-width: 640px) 50vw, 280px" priority={priority} className="h-full w-full" monogramClassName="text-5xl" />
        <div className="absolute left-2.5 top-2.5">
          <TierBadge tier={profile.category} />
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-3 pt-14 text-white">
          <div className="flex items-center gap-1.5">
            <h3 className="truncate font-display text-lg leading-tight">
              {profile.displayName}, <span className="font-sans font-light">{profile.age}</span>
            </h3>
            {profile.verified && <BadgeCheck className="size-4 shrink-0 text-[#7ee0b8]" aria-label="Verified" />}
          </div>
          <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-white/85">
            <MapPin className="size-3" aria-hidden /> {profile.city}
          </p>
        </div>
      </div>
      {reason && <p className="line-clamp-2 px-3 py-2.5 text-xs leading-relaxed text-tg-ink-2">{reason}</p>}
    </Link>
  );
}

export function TgProfileTileSkeleton() {
  return <div className="tg-shimmer aspect-[3/4] rounded-[1.4rem]" aria-hidden />;
}
