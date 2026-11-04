"use client";

import { AnimatePresence, motion, useMotionValue, useTransform, type PanInfo } from "framer-motion";
import { BadgeCheck, Heart, Info, MapPin, RotateCcw, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { useViewer } from "@/hooks/use-viewer";
import type { PublicProfile } from "@/lib/types";
import { ProfilePhoto } from "./profile-photo";

export function SwipeDeck({
  profiles,
  favoriteIds,
  onNeedMore,
  canLoadMore,
  originals,
}: {
  profiles: PublicProfile[];
  favoriteIds: Set<string>;
  onNeedMore: () => void;
  canLoadMore: boolean;
  /** Signed original photos for profiles the viewer's membership covers. */
  originals?: Record<string, string[]>;
}) {
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const { viewer } = useViewer();
  const router = useRouter();
  const toggleFav = useMutation(api.favorites.toggle);
  const current = profiles[index];
  const next = profiles[index + 1];

  const advance = async (dir: 1 | -1) => {
    if (!current) return;
    setDirection(dir);
    if (dir === 1) {
      if (!viewer) {
        toast("Sign in to save favorites", { action: { label: "Sign in", onClick: () => router.push("/login?next=/profiles") } });
      } else if (!favoriteIds.has(current._id)) {
        toggleFav({ profileId: current._id }).then(() => toast.success(`Saved ${current.displayName}`)).catch(() => {});
      }
    }
    setIndex((i) => i + 1);
    if (index + 4 >= profiles.length && canLoadMore) onNeedMore();
  };

  if (!current) {
    return (
      <div className="surface mx-auto flex max-w-sm flex-col items-center px-6 py-14 text-center">
        <h3 className="font-display text-2xl">You&apos;re all caught up</h3>
        <p className="mt-2 text-sm text-muted">{canLoadMore ? "Loading more profiles…" : "You've seen every profile matching your filters."}</p>
        {!canLoadMore && profiles.length > 0 && (
          <button onClick={() => setIndex(0)} className="mt-6 inline-flex items-center gap-2 rounded-full bg-ivory/8 px-4 py-2 text-sm ring-1 ring-line">
            <RotateCcw className="size-4" /> Start over
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-sm">
      <div className="relative aspect-[3/4.2] w-full">
        {next && (
          <div className="absolute inset-0 scale-[0.95] overflow-hidden rounded-[1.75rem] opacity-60 ring-1 ring-line">
            <ProfilePhoto src={originals?.[next._id]?.[0] ?? next.photoUrls[0]} unoptimized={!!originals?.[next._id]?.[0]} name={next.displayName} sizes="400px" className="h-full w-full" />
          </div>
        )}
        <AnimatePresence initial={false} custom={direction}>
          <SwipeCard key={current._id} profile={current} original={originals?.[current._id]?.[0]} direction={direction} onSwipe={advance} />
        </AnimatePresence>
      </div>
      <div className="mt-6 flex items-center justify-center gap-5">
        <button onClick={() => advance(-1)} aria-label="Skip" className="grid size-14 place-items-center rounded-full bg-plum text-ivory/80 ring-1 ring-line transition hover:scale-105 active:scale-95">
          <X className="size-6" />
        </button>
        <Link href={`/profiles/${current._id}`} aria-label={`View ${current.displayName}'s profile`} className="grid size-12 place-items-center rounded-full bg-plum text-gold ring-1 ring-line transition hover:scale-105">
          <Info className="size-5" />
        </Link>
        <button onClick={() => advance(1)} aria-label="Save and next" className="grid size-14 place-items-center rounded-full bg-rose text-ivory shadow-glow transition hover:scale-105 active:scale-95">
          <Heart className="size-6" />
        </button>
      </div>
      <p className="mt-3 text-center text-xs text-muted">Swipe right to save · left to skip · tap ⓘ for details</p>
    </div>
  );
}

function SwipeCard({ profile, original, direction, onSwipe }: { profile: PublicProfile; original?: string; direction: 1 | -1; onSwipe: (d: 1 | -1) => void }) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-200, 200], [-14, 14]);
  const likeOpacity = useTransform(x, [20, 120], [0, 1]);
  const nopeOpacity = useTransform(x, [-120, -20], [1, 0]);
  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x > 110 || info.velocity.x > 600) onSwipe(1);
    else if (info.offset.x < -110 || info.velocity.x < -600) onSwipe(-1);
  };
  return (
    <motion.div
      className="absolute inset-0 cursor-grab touch-pan-y overflow-hidden rounded-[1.75rem] bg-plum shadow-2xl ring-1 ring-ivory/15 active:cursor-grabbing"
      style={{ x, rotate }}
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.9}
      onDragEnd={onDragEnd}
      initial={{ scale: 0.95, opacity: 0.6 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ x: direction * 420, opacity: 0, rotate: direction * 18, transition: { duration: 0.3 } }}
    >
      <ProfilePhoto src={original ?? profile.photoUrls[0]} unoptimized={!!original} name={profile.displayName} sizes="400px" priority className="pointer-events-none h-full w-full" monogramClassName="text-8xl" />
      <motion.span style={{ opacity: likeOpacity }} className="absolute left-5 top-6 -rotate-12 rounded-xl border-2 border-success px-3 py-1 text-lg font-bold uppercase text-success">Save</motion.span>
      <motion.span style={{ opacity: nopeOpacity }} className="absolute right-5 top-6 rotate-12 rounded-xl border-2 border-error px-3 py-1 text-lg font-bold uppercase text-error">Skip</motion.span>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-5 pt-24">
        <div className="flex items-center gap-2">
          <h3 className="font-display text-3xl">{profile.displayName}, <span className="font-sans font-light">{profile.age}</span></h3>
          {profile.verified && <BadgeCheck className="size-6 text-success" aria-label="Verified" />}
        </div>
        <p className="mt-1 flex items-center gap-1 text-sm text-ivory/80"><MapPin className="size-4" /> {profile.city}</p>
        {profile.bio && <p className="mt-3 line-clamp-2 text-sm text-ivory/80">{profile.bio}</p>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {profile.interests.slice(0, 4).map((i) => <span key={i} className="rounded-full bg-ivory/15 px-2.5 py-0.5 text-xs backdrop-blur">{i}</span>)}
        </div>
      </div>
    </motion.div>
  );
}
