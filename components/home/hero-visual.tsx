"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { m } from "framer-motion";
import { BadgeCheck, EyeOff } from "lucide-react";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { TierBadge } from "@/components/profile/tier-badge";
import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";

const COVER_COUNT = 6;

/** Hero cover of up to six real profiles (placeholder tiles while loading or when there are none). */
export function HeroVisual() {
  const covers = useQuery(api.profiles.heroCovers, {});
  return <HeroCollage cards={covers && covers.length > 0 ? covers : null} loading={covers === undefined} />;
}

type CoverCard = NonNullable<FunctionReturnType<typeof api.profiles.heroCovers>>[number];

/**
 * Decorative 3 × 2 cover. It only ever shows the server-made previews, where
 * the face is blurred and the rest of the photo stays visible; no extra veil.
 */
export function HeroCollage({ cards, loading = false }: { cards: CoverCard[] | null; loading?: boolean }) {
  const slots: (CoverCard | null)[] = cards ?? Array.from({ length: COVER_COUNT }, () => null);
  return (
    <div className="relative mx-auto w-full max-w-md sm:max-w-lg lg:max-w-xl" aria-hidden={!cards}>
      <div className="absolute inset-[10%] rounded-full bg-rose/25 blur-3xl" />
      <div className="absolute bottom-[8%] right-[8%] size-44 rounded-full bg-gold/15 blur-3xl" />
      <div className="relative grid grid-cols-3 gap-2.5 pb-8 sm:gap-3.5">
        {slots.slice(0, COVER_COUNT).map((p, i) => (
          <m.div
            key={p?._id ?? i}
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08 * i, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            // Middle column sits lower for a staggered cover.
            className={cn(
              "relative overflow-hidden rounded-[1.1rem] bg-plum shadow-[0_30px_60px_-30px_rgb(0_0_0/0.95)] ring-1 sm:rounded-[1.4rem]",
              i % 3 === 1 ? "top-6 ring-gold/40" : "ring-ivory/15",
            )}
          >
            {p ? (
              <>
                {/* Loaded straight from Convex: these are public face-blurred previews, and new
                    /_next/image transformations fail with 402 once the Vercel quota is used up. */}
                <ProfilePhoto src={p.photoUrl} unoptimized name={p.displayName} sizes="(max-width: 640px) 33vw, 200px" priority={i < 3} className="aspect-[3/4] w-full" />
                <div className="absolute left-1.5 top-1.5 origin-top-left scale-90 sm:left-2 sm:top-2 sm:scale-100"><TierBadge tier={p.category} /></div>
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent p-2 pt-8 sm:p-2.5 sm:pt-10">
                  <div className="flex min-w-0 items-center gap-1 font-display text-xs sm:text-sm">
                    <span className="truncate">
                      {p.displayName}, {p.age}
                    </span>
                    {p.verified && <BadgeCheck className="size-3.5 shrink-0 text-success" />}
                  </div>
                  <div className="truncate text-[10px] text-ivory/70 sm:text-xs">{p.city}</div>
                </div>
              </>
            ) : (
              <div className={`aspect-[3/4] w-full bg-gradient-to-br from-plum-2 to-midnight-2 ${loading ? "shimmer" : ""}`} />
            )}
          </m.div>
        ))}
      </div>
      <m.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.65 }}
        className="glass absolute inset-x-0 -bottom-2 z-30 mx-auto flex w-fit items-center gap-3 whitespace-nowrap rounded-2xl px-4 py-3 ring-1 ring-gold/25 shadow-2xl"
      >
        <span className="grid size-9 place-items-center rounded-xl bg-gold/15 text-gold ring-1 ring-gold/25"><EyeOff className="size-4" /></span>
        <span className="text-sm leading-tight">
          <span className="block font-medium">Faces blurred</span>
          <span className="text-xs text-muted">Full photos for members</span>
        </span>
      </m.div>
    </div>
  );
}
