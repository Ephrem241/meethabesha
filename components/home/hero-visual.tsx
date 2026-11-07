"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { m } from "framer-motion";
import { BadgeCheck, Lock } from "lucide-react";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { TierBadge } from "@/components/profile/tier-badge";
import { api } from "@/convex/_generated/api";

/** Hero collage built from real featured profiles (monograms when photos are absent). */
export function HeroVisual() {
  const featured = useQuery(api.profiles.featured, { limit: 3 });
  return <HeroCollage cards={featured && featured.length > 0 ? featured : null} loading={featured === undefined} />;
}

type FeaturedCard = NonNullable<FunctionReturnType<typeof api.profiles.featured>>[number];

/**
 * Decorative collage; with no cards it shows placeholder tiles (pulsing while loading).
 * It always shows the face-blurred previews (`photoUrls`), never originals.
 */
export function HeroCollage({ cards, loading = false }: { cards: FeaturedCard[] | null; loading?: boolean }) {
  const positions = [
    "left-[4%] top-[12%] w-[44%] -rotate-[7deg] z-10",
    "left-[28%] top-[2%] w-[48%] rotate-[1.5deg] z-20",
    "right-[1%] top-[20%] w-[40%] rotate-[8deg] z-10",
  ];
  return (
    // Phones: a smaller collage so the featured profiles come into view sooner.
    <div className="relative mx-auto aspect-[5/4] w-full max-w-[21rem] sm:max-w-md lg:max-w-xl" aria-hidden={!cards}>
      <div className="absolute inset-[10%] rounded-full bg-rose/25 blur-3xl" />
      <div className="absolute bottom-[8%] right-[8%] size-44 rounded-full bg-gold/15 blur-3xl" />
      {(cards ?? [null, null, null]).map((p, i) => (
        <m.div
          key={p?._id ?? i}
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 * i, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className={`absolute ${positions[i]} overflow-hidden rounded-[1.5rem] bg-plum shadow-[0_40px_80px_-30px_rgb(0_0_0/0.95)] ring-1 ${i === 1 ? "ring-gold/40" : "ring-ivory/15"}`}
        >
          {p ? (
            <>
              <ProfilePhoto src={p.photoUrls[0]} name={p.displayName} sizes="300px" priority={i === 1} className="aspect-[3/4] w-full" />
              <div className="absolute left-2.5 top-2.5"><TierBadge tier={p.category} /></div>
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent p-3 pt-10">
                <div className="flex min-w-0 items-center gap-1 font-display text-base sm:text-lg">
                  <span className="truncate">
                    {p.displayName}, {p.age}
                  </span>
                  {p.verified && <BadgeCheck className="size-4 shrink-0 text-success" />}
                </div>
                <div className="truncate text-xs text-ivory/70">{p.city}</div>
              </div>
            </>
          ) : (
            <div className={`aspect-[3/4] w-full bg-gradient-to-br from-plum-2 to-midnight-2 ${loading ? "shimmer" : ""}`} />
          )}
        </m.div>
      ))}
      <m.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.65 }}
        className="glass absolute bottom-[3%] left-[6%] z-30 flex items-center gap-3 rounded-2xl px-4 py-3 ring-1 ring-gold/25 shadow-2xl"
      >
        <span className="grid size-9 place-items-center rounded-xl bg-gold/15 text-gold ring-1 ring-gold/25"><Lock className="size-4" /></span>
        <span className="text-sm leading-tight">
          <span className="block font-medium">Private by design</span>
          <span className="text-xs text-muted">Contacts shared only with consent</span>
        </span>
      </m.div>
    </div>
  );
}
