"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { motion } from "framer-motion";
import { BadgeCheck, Lock } from "lucide-react";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { api } from "@/convex/_generated/api";

/** Hero collage built from real featured profiles (monograms when photos are absent). */
export function HeroVisual() {
  const featured = useQuery(api.profiles.featured, { limit: 3 });
  return <HeroCollage cards={featured && featured.length > 0 ? featured : null} loading={featured === undefined} />;
}

type FeaturedCard = NonNullable<FunctionReturnType<typeof api.profiles.featured>>[number];

/** Decorative collage; with no cards it shows placeholder tiles (pulsing while loading). */
export function HeroCollage({ cards, loading = false }: { cards: FeaturedCard[] | null; loading?: boolean }) {
  const positions = [
    "left-[6%] top-[10%] w-[46%] -rotate-6 z-10",
    "left-[30%] top-[2%] w-[48%] rotate-2 z-20",
    "right-[2%] top-[18%] w-[42%] rotate-[8deg] z-10",
  ];
  return (
    <div className="relative mx-auto aspect-[5/4] w-full max-w-xl" aria-hidden={!cards}>
      <div className="absolute inset-[8%] rounded-full bg-rose/25 blur-3xl" />
      <div className="absolute bottom-[10%] right-[10%] size-40 rounded-full bg-gold/15 blur-3xl" />
      {(cards ?? [null, null, null]).map((p, i) => (
        <motion.div
          key={p?._id ?? i}
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 * i, duration: 0.6, ease: "easeOut" }}
          className={`absolute ${positions[i]} overflow-hidden rounded-[1.5rem] bg-plum ring-1 ring-ivory/15 shadow-2xl`}
        >
          {p ? (
            <>
              <ProfilePhoto src={p.photoUrls[0]} name={p.displayName} sizes="300px" priority={i === 1} className="aspect-[3/4] w-full" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-3">
                <div className="flex items-center gap-1 font-display text-lg">
                  {p.displayName}, {p.age} {p.verified && <BadgeCheck className="size-4 text-success" />}
                </div>
                <div className="text-xs text-ivory/70">{p.city}</div>
              </div>
            </>
          ) : (
            <div className={`aspect-[3/4] w-full bg-gradient-to-br from-plum-2 to-midnight-2 ${loading ? "animate-pulse" : ""}`} />
          )}
        </motion.div>
      ))}
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.6 }}
        className="absolute bottom-[4%] left-[10%] z-30 flex items-center gap-2.5 rounded-2xl bg-midnight/85 px-4 py-3 ring-1 ring-line backdrop-blur-xl"
      >
        <span className="grid size-9 place-items-center rounded-xl bg-gold/15 text-gold"><Lock className="size-4" /></span>
        <span className="text-sm leading-tight">
          <span className="block font-medium">Private by design</span>
          <span className="text-xs text-muted">Contacts shared only with consent</span>
        </span>
      </motion.div>
    </div>
  );
}
