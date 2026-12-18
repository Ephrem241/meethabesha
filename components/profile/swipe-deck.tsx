"use client";

import { useMutation } from "@/lib/rpc/react";
import { AnimatePresence, domMax, LazyMotion, m, useMotionValue, useReducedMotion, useTransform, type PanInfo } from "framer-motion";
import { BadgeCheck, Heart, Info, MapPin, RotateCcw, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { useViewer } from "@/hooks/use-viewer";
import type { PublicProfile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ProfilePhoto } from "./profile-photo";
import { TierBadge } from "./tier-badge";

/**
 * Swipe discovery. On phones the deck fills the screen between the toolbar
 * and the bottom navigation (full portrait card, actions in thumb reach); on
 * larger screens it is a centred card. Right / Save adds to favourites.
 */
export function SwipeDeck({
  profiles,
  favoriteIds,
  originals,
  onNeedMore,
  canLoadMore,
}: {
  profiles: PublicProfile[];
  favoriteIds: Set<string>;
  originals?: Record<string, string[]>;
  onNeedMore: () => void;
  canLoadMore: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const { viewer } = useViewer();
  const router = useRouter();
  const reduced = useReducedMotion();
  const toggleFav = useMutation(api.favorites.toggle);
  const current = profiles[index];
  const next = profiles[index + 1];
  const busy = useRef(false);

  const advance = useCallback(
    (dir: 1 | -1) => {
      if (!current || busy.current) return;
      busy.current = true;
      setTimeout(() => (busy.current = false), 220);
      if (!reduced && typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(10);
      setDirection(dir);
      if (dir === 1) {
        if (!viewer) {
          toast("Sign in to save favorites", { action: { label: "Sign in", onClick: () => router.push("/login?next=/profiles?mode=swipe") } });
        } else if (!favoriteIds.has(current._id)) {
          toggleFav({ profileId: current._id }).then(() => toast.success(`Saved ${current.displayName}`)).catch(() => {});
        }
      }
      setIndex((i) => i + 1);
      if (index + 4 >= profiles.length && canLoadMore) onNeedMore();
    },
    [current, reduced, viewer, favoriteIds, toggleFav, router, index, profiles.length, canLoadMore, onNeedMore],
  );

  // Keyboard: ← skip, → save (ignored while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "ArrowLeft") advance(-1);
      else if (e.key === "ArrowRight") advance(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [advance]);

  if (!current) {
    return (
      <div className="surface hairline-gold mx-auto flex max-w-sm flex-col items-center px-6 py-14 text-center">
        <span className="mb-5 grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-rose/25 to-gold/10 text-gold ring-1 ring-gold/25">
          <Heart className="size-6" />
        </span>
        <h3 className="font-display text-2xl">You&apos;re all caught up</h3>
        <p className="mt-2 text-sm text-muted">{canLoadMore ? "Loading more profiles…" : "You've seen every profile matching your filters."}</p>
        {!canLoadMore && profiles.length > 0 && (
          <button onClick={() => setIndex(0)} className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full bg-ivory/8 px-5 text-sm ring-1 ring-gold/30 transition hover:bg-gold/10">
            <RotateCcw className="size-4 text-gold" /> Start over
          </button>
        )}
      </div>
    );
  }

  const nextOrig = next ? originals?.[next._id]?.[0] : undefined;
  return (
    <LazyMotion features={domMax}>
      <div
        className={cn(
          "mx-auto flex w-full flex-col md:max-w-sm",
          // Phones: fill the space between the sticky toolbar and the bottom navigation.
          "max-md:h-[calc(100dvh-var(--header-h)-1px-env(safe-area-inset-top)-var(--swipe-offset,4.75rem)-var(--nav-h)-env(safe-area-inset-bottom)-1rem)] max-md:min-h-[24rem]",
        )}
      >
        <div className="relative min-h-0 flex-1 md:aspect-[3/4.2] md:flex-none">
          {next && (
            <div className="absolute inset-0 translate-y-2.5 scale-[0.95] overflow-hidden rounded-[1.75rem] opacity-45 ring-1 ring-ivory/10" aria-hidden>
              <ProfilePhoto src={nextOrig ?? next.photoUrls[0]} unoptimized={!!nextOrig} name={next.displayName} sizes="(max-width: 768px) 100vw, 384px" className="h-full w-full" />
            </div>
          )}
          <AnimatePresence initial={false} custom={direction}>
            <SwipeCard key={current._id} profile={current} originalUrl={originals?.[current._id]?.[0]} onSwipe={advance} />
          </AnimatePresence>
        </div>
        <div className="flex shrink-0 items-center justify-center gap-6 pt-3 md:mt-5 md:pt-0">
          <button
            onClick={() => advance(-1)}
            aria-label="Skip"
            className="grid size-[3.75rem] place-items-center rounded-full bg-plum-2 text-ivory/80 shadow-[var(--shadow-card)] ring-1 ring-ivory/12 transition hover:text-error hover:ring-error/40 active:scale-90 md:size-16"
          >
            <X className="size-7" />
          </button>
          <Link
            href={`/profiles/${current._id}`}
            aria-label={`View ${current.displayName}'s profile`}
            className="grid size-12 place-items-center rounded-full bg-plum-2 text-gold ring-1 ring-gold/30 transition hover:bg-gold/10 active:scale-90"
          >
            <Info className="size-5" />
          </Link>
          <button
            onClick={() => advance(1)}
            aria-label="Save and next"
            className="grid size-[3.75rem] place-items-center rounded-full bg-gradient-to-b from-rose-hover to-rose text-ivory shadow-glow ring-1 ring-white/10 transition active:scale-90 md:size-16"
          >
            <Heart className="size-7" />
          </button>
        </div>
        <p className="mt-3 hidden text-center text-xs tracking-wide text-muted md:block">Swipe or use ← → · tap ⓘ for details</p>
      </div>
    </LazyMotion>
  );
}

const cardVariants = {
  enter: { scale: 0.95, opacity: 0.6 },
  center: { scale: 1, opacity: 1, x: 0, rotate: 0 },
  // `custom` comes from AnimatePresence, so the leaving card always uses the latest direction.
  exit: (dir: 1 | -1) => ({ x: dir * 440, opacity: 0, rotate: dir * 18, transition: { duration: 0.28 } }),
};

function SwipeCard({ profile, originalUrl, onSwipe }: { profile: PublicProfile; originalUrl?: string | null; onSwipe: (d: 1 | -1) => void }) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-200, 200], [-12, 12]);
  const likeOpacity = useTransform(x, [20, 110], [0, 1]);
  const nopeOpacity = useTransform(x, [-110, -20], [1, 0]);
  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x > 100 || info.velocity.x > 550) onSwipe(1);
    else if (info.offset.x < -100 || info.velocity.x < -550) onSwipe(-1);
  };
  return (
    <m.div
      className="absolute inset-0 cursor-grab touch-pan-y overflow-hidden rounded-[1.75rem] bg-plum shadow-[0_40px_80px_-30px_rgb(0_0_0/0.95)] ring-1 ring-gold/25 will-change-transform active:cursor-grabbing"
      style={{ x, rotate }}
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.85}
      onDragEnd={onDragEnd}
      variants={cardVariants}
      initial="enter"
      animate="center"
      exit="exit"
    >
      <ProfilePhoto
        src={originalUrl ?? profile.photoUrls[0]}
        unoptimized={!!originalUrl}
        name={profile.displayName}
        sizes="(max-width: 768px) 100vw, 384px"
        priority
        className="pointer-events-none h-full w-full"
        monogramClassName="text-8xl"
      />
      <m.span style={{ opacity: likeOpacity }} className="absolute left-5 top-6 -rotate-12 rounded-xl border-2 border-success bg-black/20 px-3 py-1 text-lg font-bold uppercase text-success">
        Save
      </m.span>
      <m.span style={{ opacity: nopeOpacity }} className="absolute right-5 top-6 rotate-12 rounded-xl border-2 border-error bg-black/20 px-3 py-1 text-lg font-bold uppercase text-error">
        Skip
      </m.span>
      <div className="pointer-events-none absolute left-4 top-4">
        <TierBadge tier={profile.category} size="md" />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/60 to-transparent p-5 pt-24">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate font-display text-[1.9rem] leading-tight">
            {profile.displayName}, <span className="font-sans font-light">{profile.age}</span>
          </h3>
          {profile.verified && <BadgeCheck className="size-6 shrink-0 fill-success/20 text-success" aria-label="Verified" />}
        </div>
        <p className="mt-1 flex items-center gap-1 truncate text-sm text-ivory/80">
          <MapPin className="size-4 shrink-0 text-gold" /> {profile.city}
        </p>
        {profile.bio && <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-ivory/80">{profile.bio}</p>}
        {profile.interests.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {profile.interests.slice(0, 3).map((i) => (
              <span key={i} className="rounded-full bg-ivory/15 px-2.5 py-0.5 text-xs">
                {i}
              </span>
            ))}
          </div>
        )}
      </div>
    </m.div>
  );
}

