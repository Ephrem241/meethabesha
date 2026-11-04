"use client";

import { useQuery } from "convex/react";
import { ArrowLeft, BadgeCheck, Globe, Heart, Lock, MapPin, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FavoriteButton } from "@/components/profile/favorite-button";
import { ProfilePhoto } from "@/components/profile/profile-photo";
import { TierBadge } from "@/components/profile/tier-badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { TIER_LABEL } from "@/convex/lib/tiers";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";
import { useViewer } from "@/hooks/use-viewer";
import type { PublicProfile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SafetyActions } from "./safety-actions";
import { UnlockPanel } from "./unlock-panel";

export function ProfileDetail({ id, initialProfile }: { id: string; initialProfile?: PublicProfile | null }) {
  // Server-rendered snapshot until the live subscription connects, then live updates (e.g. unpublished → null).
  const live = useQuery(api.profiles.get, { id });
  const profile = live === undefined ? initialProfile : live;
  const status = useQuery(api.unlocks.statusForProfile, { profileId: id });
  const { viewer, isLoading: viewerLoading } = useViewer();
  const originals = useAuthorizedPhotos(profile ? [profile._id] : [], { mainOnly: false });
  const router = useRouter();

  // Premium content the viewer's membership doesn't cover: send them to the plans page.
  // Only once the LIVE (viewer-aware) result is in; the server snapshot is anonymous.
  const seesEverything = !!viewer?.isStaff || viewer?.subscription?.tier === "SUPER_VVIP";
  const redirectToPlans = live === null && !viewerLoading && !seesEverything;
  useEffect(() => {
    if (redirectToPlans) router.replace(`/plans?reason=premium&next=${encodeURIComponent(`/profiles/${id}`)}`);
  }, [redirectToPlans, router, id]);

  if (profile === undefined || (profile === null && (live === undefined || redirectToPlans))) return <DetailSkeleton />;
  if (profile === null) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <h1 className="font-display text-3xl">Profile not available</h1>
        <p className="mt-3 text-muted">This profile may have been removed or hidden.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Button asChild><Link href="/profiles">Back to discovery</Link></Button>
        </div>
      </div>
    );
  }

  const isFavorite = status?.signedIn ? status.isFavorite : false;
  const full = originals[profile._id];

  return (
    <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 sm:py-8">
      <button
        onClick={() => (window.history.length > 1 ? router.back() : router.push("/profiles"))}
        className="mb-4 inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm text-muted hover:bg-ivory/6 hover:text-ivory"
      >
        <ArrowLeft className="size-4" /> Back to discovery
      </button>
      <div className="grid gap-8 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
        <div>
          <Gallery
            photos={full ?? profile.photoUrls}
            original={!!full}
            name={profile.displayName}
            favorite={<FavoriteButton profileId={profile._id} isFavorite={isFavorite} size="lg" />}
          />
          {!full && profile.photoUrls.length > 0 && (
            <p className="mt-3 flex items-center gap-2 text-xs text-muted">
              <Lock className="size-3.5 shrink-0 text-gold" />
              Faces are blurred in this preview. A {TIER_LABEL[profile.category]} membership or higher shows the full photos.
            </p>
          )}
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <TierBadge tier={profile.category} size="md" />
            {profile.verified ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-success/12 px-3 py-1 text-xs font-medium text-success ring-1 ring-success/30">
                <BadgeCheck className="size-3.5" /> Verified profile
              </span>
            ) : (
              <span className="rounded-full bg-ivory/6 px-3 py-1 text-xs text-muted ring-1 ring-line">Verification pending</span>
            )}
            {profile.featured && <span className="inline-flex items-center gap-1 rounded-full bg-gold/12 px-3 py-1 text-xs text-gold ring-1 ring-gold/25"><Sparkles className="size-3.5" /> Free preview</span>}
          </div>
          <h1 className="mt-4 font-display text-4xl sm:text-5xl">
            {profile.displayName}, <span className="font-sans font-extralight">{profile.age}</span>
          </h1>
          <p className="mt-2 flex items-center gap-1.5 text-ivory/75">
            <MapPin className="size-4" /> {profile.city}{profile.approximateLocation ? ` · ${profile.approximateLocation}` : ""}
          </p>

          <div className="mt-6">
            <UnlockPanel profileId={profile._id} profileName={profile.displayName} status={status} />
          </div>

          {profile.bio && (
            <Section title="About">
              <p className="whitespace-pre-line leading-relaxed text-ivory/85">{profile.bio}</p>
            </Section>
          )}
          {profile.interests.length > 0 && (
            <Section title="Interests">
              <Chips items={profile.interests} />
            </Section>
          )}
          {profile.datingIntentions.length > 0 && (
            <Section title="Looking for" icon={<Heart className="size-4" />}>
              <Chips items={profile.datingIntentions} tone="rose" />
            </Section>
          )}
          {profile.languages.length > 0 && (
            <Section title="Languages" icon={<Globe className="size-4" />}>
              <Chips items={profile.languages} />
            </Section>
          )}
          {profile.gender && (
            <Section title="Details">
              <p className="text-sm text-ivory/80">{profile.gender}</p>
            </Section>
          )}
          <div className="mt-8 border-t border-line pt-6">
            <SafetyActions profileId={profile._id} profileName={profile.displayName} isBlocked={status?.signedIn ? status.isBlocked : false} signedIn={!!status?.signedIn} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Gallery({ photos, original, name, favorite }: { photos: string[]; original: boolean; name: string; favorite: React.ReactNode }) {
  const [active, setActive] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const goTo = (i: number) => {
    setActive(i);
    scroller.current?.children[i]?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
  };
  return (
    <div className="lg:sticky lg:top-24 lg:self-start">
      <div className="relative -mx-4 sm:mx-0">
        <div
          ref={scroller}
          className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto sm:rounded-[1.75rem]"
          onScroll={(e) => {
            const el = e.currentTarget;
            setActive(Math.round(el.scrollLeft / el.clientWidth));
          }}
        >
          {(photos.length ? photos : [null]).map((src, i) => (
            <div key={i} className="w-full shrink-0 snap-start">
              <ProfilePhoto src={src} unoptimized={original} name={name} sizes="(max-width: 1024px) 100vw, 600px" priority={i === 0} className="aspect-[4/5] w-full" monogramClassName="text-8xl" />
            </div>
          ))}
        </div>
        <div className="absolute right-4 top-4 sm:right-4">{favorite}</div>
        {photos.length > 1 && (
          <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5">
            {photos.map((_, i) => (
              <button key={i} onClick={() => goTo(i)} aria-label={`Photo ${i + 1}`} className={cn("h-1.5 rounded-full transition-all", active === i ? "w-6 bg-ivory" : "w-1.5 bg-ivory/50")} />
            ))}
          </div>
        )}
      </div>
      {photos.length > 1 && (
        <div className="no-scrollbar mt-3 hidden gap-2 overflow-x-auto sm:flex">
          {photos.map((src, i) => (
            <button key={i} onClick={() => goTo(i)} aria-label={`Show photo ${i + 1}`} className={cn("shrink-0 overflow-hidden rounded-xl ring-2 transition", active === i ? "ring-gold" : "ring-transparent opacity-70 hover:opacity-100")}>
              <ProfilePhoto src={src} unoptimized={original} name={name} sizes="80px" className="size-20" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-gold">{icon}{title}</h2>
      {children}
    </section>
  );
}

function Chips({ items, tone }: { items: string[]; tone?: "rose" }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((i) => (
        <span key={i} className={cn("rounded-full px-3 py-1.5 text-sm ring-1", tone === "rose" ? "bg-rose/10 text-ivory ring-rose/30" : "bg-ivory/6 text-ivory/85 ring-line")}>{i}</span>
      ))}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:px-6 lg:grid-cols-[1.1fr_1fr]">
      <Skeleton className="aspect-[4/5] rounded-[1.75rem]" />
      <div className="space-y-4">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-40 w-full rounded-[1.4rem]" />
        <Skeleton className="h-24 w-full" />
      </div>
    </div>
  );
}
