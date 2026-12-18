"use client";

import { useMutation, usePaginatedQuery, useQuery } from "@/lib/rpc/react";
import { AnimatePresence, motion, useMotionValue, useTransform, type PanInfo } from "framer-motion";
import { BadgeCheck, Heart, Info, MapPin, RotateCcw, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { TierBadge } from "@/components/profile/tier-badge";
import { useTelegram } from "@/components/tg/telegram-provider";
import { TgButton, TgEmpty, TgHeader } from "@/components/tg/ui";
import { api } from "@/convex/_generated/api";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";
import type { PublicProfile } from "@/lib/types";

/** 4. Swipe discovery: right saves to favorites (same favorites as the website), left skips. */
export default function TgSwipe() {
  const { t, haptic } = useTelegram();
  const feed = usePaginatedQuery(api.profiles.discover, {}, { initialNumItems: 12 });
  const favs = useQuery(api.favorites.myIds, {});
  const favSet = useMemo(() => new Set<string>(favs ?? []), [favs]);
  const toggle = useMutation(api.favorites.toggle);
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const current = feed.results[index];
  const next = feed.results[index + 1];
  // Unblurred main photos for profiles the member's tier covers (the server decides which).
  const originals = useAuthorizedPhotos(feed.results.slice(index, index + 12).map((p) => p._id));

  const advance = (d: 1 | -1) => {
    if (!current) return;
    setDir(d);
    haptic(d === 1 ? "medium" : "light");
    if (d === 1 && !favSet.has(current._id)) toggle({ profileId: current._id }).catch(() => {});
    setIndex((i) => i + 1);
    if (index + 4 >= feed.results.length && feed.status === "CanLoadMore") feed.loadMore(12);
  };

  return (
    <>
      <TgHeader title={t("tg.nav.swipe")} subtitle={t("tg.swipe.hint")} />
      {feed.status === "LoadingFirstPage" ? (
        <div className="tg-shimmer mx-auto aspect-[3/4.2] max-w-sm rounded-[1.75rem]" />
      ) : !current ? (
        <TgEmpty
          icon={<Heart />}
          title={t("tg.swipe.done")}
          description={feed.status === "CanLoadMore" ? t("common.loading") : t("discover.end")}
          action={feed.results.length > 0 && feed.status !== "CanLoadMore" ? <TgButton variant="outline" onClick={() => setIndex(0)}><RotateCcw /> {t("tg.swipe.startOver")}</TgButton> : undefined}
        />
      ) : (
        <div className="mx-auto w-full max-w-sm">
          <div className="relative aspect-[3/4.2] w-full">
            {next && (
              <div className="absolute inset-0 translate-y-3 scale-[0.94] overflow-hidden rounded-[1.75rem] opacity-60">
                <ProfilePhoto src={originals[next._id]?.[0] ?? next.photoUrls[0]} unoptimized={!!originals[next._id]?.[0]} name={next.displayName} sizes="400px" className="h-full w-full" />
              </div>
            )}
            <AnimatePresence initial={false} custom={dir}>
              <SwipeCard key={current._id} profile={current} original={originals[current._id]?.[0]} dir={dir} onSwipe={advance} saveLabel={t("tg.profile.save")} skipLabel={t("tg.swipe.skip")} />
            </AnimatePresence>
          </div>
          <div className="mt-7 flex items-center justify-center gap-6">
            <button onClick={() => advance(-1)} aria-label={t("tg.swipe.skip")} className="grid size-16 place-items-center rounded-full bg-tg-surface text-tg-ink-2 shadow-tg ring-1 ring-tg-line transition active:scale-90">
              <X className="size-7" />
            </button>
            <Link href={`/tg/profile/${current._id}`} aria-label={current.displayName} className="grid size-12 place-items-center rounded-full bg-tg-surface text-tg-gold shadow-tg ring-1 ring-tg-line">
              <Info className="size-5" />
            </Link>
            <button onClick={() => advance(1)} aria-label={t("tg.profile.save")} className="grid size-16 place-items-center rounded-full bg-gradient-to-b from-tg-burgundy-2 to-tg-burgundy text-tg-on-accent shadow-[0_14px_30px_-12px_rgb(122_31_61/0.8)] transition active:scale-90">
              <Heart className="size-7" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function SwipeCard({ profile, original, dir, onSwipe, saveLabel, skipLabel }: { profile: PublicProfile; original?: string; dir: 1 | -1; onSwipe: (d: 1 | -1) => void; saveLabel: string; skipLabel: string }) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-200, 200], [-12, 12]);
  const save = useTransform(x, [20, 120], [0, 1]);
  const skip = useTransform(x, [-120, -20], [1, 0]);
  const end = (_: unknown, info: PanInfo) => {
    if (info.offset.x > 110 || info.velocity.x > 600) onSwipe(1);
    else if (info.offset.x < -110 || info.velocity.x < -600) onSwipe(-1);
  };
  return (
    <motion.div
      className="absolute inset-0 cursor-grab touch-pan-y overflow-hidden rounded-[1.75rem] bg-tg-surface shadow-tg-lift ring-1 ring-tg-line active:cursor-grabbing"
      style={{ x, rotate }}
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.9}
      onDragEnd={end}
      initial={{ scale: 0.95, opacity: 0.6 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ x: dir * 420, opacity: 0, rotate: dir * 16, transition: { duration: 0.28 } }}
    >
      <ProfilePhoto src={original ?? profile.photoUrls[0]} unoptimized={!!original} name={profile.displayName} sizes="400px" priority className="pointer-events-none h-full w-full" monogramClassName="text-8xl" />
      <motion.span style={{ opacity: save }} className="absolute left-5 top-6 -rotate-12 rounded-xl border-2 border-[#7ee0b8] px-3 py-1 text-lg font-bold uppercase text-[#7ee0b8]">{saveLabel}</motion.span>
      <motion.span style={{ opacity: skip }} className="absolute right-5 top-6 rotate-12 rounded-xl border-2 border-[#ff9b93] px-3 py-1 text-lg font-bold uppercase text-[#ff9b93]">{skipLabel}</motion.span>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-5 pt-28 text-white">
        <TierBadge tier={profile.category} size="md" />
        <div className="mt-3 flex items-center gap-2">
          <h2 className="font-display text-3xl">{profile.displayName}, <span className="font-sans font-light">{profile.age}</span></h2>
          {profile.verified && <BadgeCheck className="size-6 text-[#7ee0b8]" aria-label="Verified" />}
        </div>
        <p className="mt-1 flex items-center gap-1 text-sm text-white/85"><MapPin className="size-4" /> {profile.city}</p>
        {profile.bio && <p className="mt-2.5 line-clamp-2 text-sm text-white/85">{profile.bio}</p>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {profile.interests.slice(0, 4).map((i) => <span key={i} className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs backdrop-blur">{i}</span>)}
        </div>
      </div>
    </motion.div>
  );
}
