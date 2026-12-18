"use client";

import { useConvexAuth, useQuery } from "@/lib/rpc/react";
import { ArrowLeft, BadgeCheck, ChevronLeft, ChevronRight, EyeOff, Heart, Lock, MapPin, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AskAdminButton } from "@/components/inquiries/ask-admin-button";
import { RequestMeetingButton } from "@/components/meetings/request-meeting-button";
import { FavoriteButton } from "@/components/profile/favorite-button";
import { ProfileCard } from "@/components/profile/profile-card";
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
  const { isLoading: authLoading } = useConvexAuth();
  // Wait for auth to settle before querying live so authenticated subscribers don't get an anonymous null response.
  const live = useQuery(api.profiles.get, authLoading ? "skip" : { id });
  const profile = live === undefined ? initialProfile : live;
  const status = useQuery(api.unlocks.statusForProfile, authLoading ? "skip" : { profileId: id });
  const { viewer, isLoading: viewerLoading } = useViewer();
  // Unblurred originals when the viewer's membership covers this profile (the server decides).
  const originals = useAuthorizedPhotos(profile ? [profile._id] : [], { mainOnly: false });
  const router = useRouter();

  // Premium content the viewer's membership doesn't cover: send them to the plans page
  // once auth and viewer state have both settled.
  const seesEverything = !!viewer?.isStaff || viewer?.subscription?.tier === "SUPER_VVIP";
  const redirectToPlans = !authLoading && !viewerLoading && live === null && !seesEverything;
  useEffect(() => {
    if (redirectToPlans) router.replace(`/plans?reason=premium&next=${encodeURIComponent(`/profiles/${id}`)}`);
  }, [redirectToPlans, router, id]);

  if (profile === undefined || (profile === null && (authLoading || live === undefined || redirectToPlans))) return <DetailSkeleton />;
  if (profile === null) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-gold/10 text-gold ring-1 ring-gold/25"><Lock className="size-6" /></span>
        <h1 className="mt-6 font-display text-3xl">Profile not available</h1>
        <p className="mt-3 text-muted">This profile may have been removed or hidden.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Button asChild><Link href="/profiles">Back to discovery</Link></Button>
        </div>
      </div>
    );
  }

  const isFavorite = status?.signedIn ? status.isFavorite : false;
  const full = originals[profile._id];
  const facts = [
    { k: "Age", v: String(profile.age) },
    { k: "City", v: profile.city },
    profile.approximateLocation ? { k: "Area", v: profile.approximateLocation } : null,
    profile.gender ? { k: "Gender", v: profile.gender } : null,
    profile.languages.length > 0 ? { k: profile.languages.length === 1 ? "Language" : "Languages", v: profile.languages.join(", ") } : null,
  ].filter((f): f is { k: string; v: string } => !!f);

  return (
    <div className="relative">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_60%_100%_at_70%_0%,rgba(200,45,105,0.14),transparent_70%)]" aria-hidden />
      <div className="relative mx-auto max-w-6xl px-4 py-4 sm:px-6 sm:py-8">
        <button
          onClick={() => (window.history.length > 1 ? router.back() : router.push("/profiles"))}
          className="-ml-2 mb-3 inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm text-muted transition hover:bg-ivory/6 hover:text-ivory sm:mb-4"
        >
          <ArrowLeft className="size-4" /> Back to discovery
        </button>
        <div className="grid gap-6 sm:gap-8 lg:grid-cols-[1.1fr_1fr] lg:gap-14">
          <div>
            <Gallery
              photos={full ?? profile.photoUrls}
              original={!!full}
              name={profile.displayName}
              favorite={<FavoriteButton profileId={profile._id} isFavorite={isFavorite} size="lg" />}
            />
            {!full && profile.photoUrls.length > 0 && (
              <p className="mt-4 flex items-start gap-2.5 rounded-2xl bg-gold/[0.06] p-3.5 text-xs leading-relaxed text-ivory/75 ring-1 ring-gold/20">
                <EyeOff className="mt-px size-3.5 shrink-0 text-gold" />
                Faces are blurred in this preview. A {TIER_LABEL[profile.category]} membership or higher shows the full photos and opens contact details.
              </p>
            )}
          </div>
          <div className="animate-fade-up">
            <div className="flex flex-wrap items-center gap-2">
              <TierBadge tier={profile.category} size="md" />
              {profile.verified ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-success/12 px-3 py-1 text-xs font-medium text-success ring-1 ring-success/30">
                  <BadgeCheck className="size-3.5" /> Verified profile
                </span>
              ) : (
                <span className="rounded-full bg-ivory/6 px-3 py-1 text-xs text-muted ring-1 ring-line">Verification pending</span>
              )}
              {profile.featured && <span className="inline-flex items-center gap-1 rounded-full bg-rose/15 px-3 py-1 text-xs text-[#ff8db6] ring-1 ring-rose/30"><Sparkles className="size-3.5" /> Free preview</span>}
            </div>
            <h1 className="mt-4 break-words font-display text-[2.3rem] leading-[1.05] sm:mt-5 sm:text-[3.4rem]">
              {profile.displayName}<span className="font-sans font-extralight text-ivory/80">, {profile.age}</span>
            </h1>
            <p className="mt-3 flex items-center gap-1.5 text-ivory/70">
              <MapPin className="size-4 text-gold" /> {profile.city}{profile.approximateLocation ? ` · ${profile.approximateLocation}` : ""}
            </p>

            <div className="mt-7">
              <UnlockPanel profileId={profile._id} profileName={profile.displayName} status={status} />
            </div>
            <div className="mt-3">
              <RequestMeetingButton profileId={profile._id} />
            </div>
            <div className="mt-3">
              <AskAdminButton profileId={profile._id} profileName={profile.displayName} />
            </div>

            <Section title="Quick facts">
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-ivory/[0.07] ring-1 ring-line">
                {facts.map((f, i) => (
                  <div key={f.k} className={cn("bg-midnight-2 px-4 py-3", facts.length % 2 === 1 && i === facts.length - 1 && "col-span-2")}>
                    <dt className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">{f.k}</dt>
                    <dd className="mt-1 text-sm text-ivory/90">{f.v}</dd>
                  </div>
                ))}
              </dl>
            </Section>

            {profile.bio && (
              <Section title="About">
                <p className="whitespace-pre-line leading-relaxed text-ivory/80">{profile.bio}</p>
              </Section>
            )}
            {profile.interests.length > 0 && (
              <Section title="Interests">
                <Chips items={profile.interests} />
              </Section>
            )}
            {profile.datingIntentions.length > 0 && (
              <Section title="Looking for" icon={<Heart className="size-3.5" />}>
                <Chips items={profile.datingIntentions} tone="rose" />
              </Section>
            )}
            <div className="mt-10 rounded-2xl bg-ivory/[0.02] p-4 ring-1 ring-line">
              <SafetyActions profileId={profile._id} profileName={profile.displayName} isBlocked={status?.signedIn ? status.isBlocked : false} signedIn={!!status?.signedIn} />
            </div>
          </div>
        </div>
        <RelatedProfiles id={profile._id} />
      </div>
      <UnlockBarSpacer />
    </div>
  );
}

/** Room for the sticky mobile unlock bar, so the end of the page isn't covered. */
function UnlockBarSpacer() {
  return <div className="h-20 md:hidden" aria-hidden />;
}

/** "More profiles like this": only profiles the viewer may already browse (server-checked), blurred previews. */
function RelatedProfiles({ id }: { id: string }) {
  const rows = useQuery(api.profiles.related, { id });
  const favs = useQuery(api.favorites.myIds, {});
  const favSet = new Set<string>(favs ?? []);
  const originals = useAuthorizedPhotos((rows ?? []).slice(0, 8).map((p) => p._id));
  if (!rows || rows.length === 0) return null;
  return (
    <section className="mt-14 lg:mt-20" aria-labelledby="related-heading">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Keep exploring</p>
          <h2 id="related-heading" className="mt-1.5 font-display text-2xl sm:text-3xl">More profiles like this</h2>
        </div>
        <Link href="/profiles" className="inline-flex min-h-11 shrink-0 items-center text-sm text-gold hover:underline">
          See all
        </Link>
      </div>
      <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-5 sm:overflow-visible sm:px-0 lg:grid-cols-4">
        {rows.slice(0, 8).map((p) => (
          <ProfileCard key={p._id} profile={p} isFavorite={favSet.has(p._id)} originalUrl={originals[p._id]?.[0]} className="w-[44vw] max-w-[220px] shrink-0 snap-start sm:w-auto sm:max-w-none" />
        ))}
      </div>
    </section>
  );
}

function Gallery({ photos, original, name, favorite }: { photos: string[]; original: boolean; name: string; favorite: React.ReactNode }) {
  const [active, setActive] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const goTo = (i: number) => {
    const n = Math.max(0, Math.min(photos.length - 1, i));
    setActive(n);
    const el = scroller.current;
    if (el) el.scrollTo({ left: n * el.clientWidth, behavior: "smooth" });
  };
  const many = photos.length > 1;

  // Track the visible photo without a handler on every scroll event.
  useEffect(() => {
    const root = scroller.current;
    if (!root || !many) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.index));
      },
      { root, threshold: 0.6 },
    );
    Array.from(root.children).forEach((c) => io.observe(c));
    return () => io.disconnect();
  }, [many, photos.length]);

  return (
    <div className="lg:sticky lg:top-24 lg:self-start">
      <div className="group relative -mx-4 sm:mx-0">
        <div ref={scroller} className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain ring-gold/20 sm:rounded-[1.75rem] sm:ring-1">
          {(photos.length ? photos : [null]).map((src, i) => (
            <div key={i} data-index={i} className="w-full shrink-0 snap-start">
              {/* First photo eager (largest paint); the rest lazy-load. */}
              <ProfilePhoto src={src} unoptimized={original} name={name} sizes="(max-width: 1024px) 100vw, 600px" priority={i === 0} className="aspect-[4/5] w-full" monogramClassName="text-8xl" />
            </div>
          ))}
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/60 to-transparent sm:rounded-b-[1.75rem]" aria-hidden />
        {/* Phones: tap the left or right side to move between photos. */}
        {many && (
          <>
            <button type="button" aria-label="Previous photo" onClick={() => goTo(active - 1)} className="absolute inset-y-16 left-0 w-1/3 sm:hidden" />
            <button type="button" aria-label="Next photo" onClick={() => goTo(active + 1)} className="absolute inset-y-16 right-0 w-1/3 sm:hidden" />
          </>
        )}
        <div className="absolute right-3 top-3 sm:right-4 sm:top-4">{favorite}</div>
        <div className="pointer-events-none absolute left-3 top-3 flex flex-col items-start gap-2 sm:left-4 sm:top-4">
          {many && (
            <span className="rounded-full bg-midnight/70 px-3 py-1 text-xs font-medium tabular-nums text-ivory/90 ring-1 ring-ivory/15">
              {active + 1} / {photos.length}
            </span>
          )}
          {!original && photos.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-midnight/70 px-3 py-1 text-[11px] font-medium text-gold-soft ring-1 ring-gold/25">
              <EyeOff className="size-3.5" aria-hidden /> Faces blurred for privacy
            </span>
          )}
        </div>
        {many && (
          <>
            <button
              onClick={() => goTo(active - 1)}
              disabled={active === 0}
              aria-label="Previous photo"
              className="absolute left-3 top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-midnight/60 text-ivory ring-1 ring-ivory/15 backdrop-blur-md transition hover:bg-midnight/80 hover:ring-gold/40 disabled:opacity-0 sm:grid sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              onClick={() => goTo(active + 1)}
              disabled={active === photos.length - 1}
              aria-label="Next photo"
              className="absolute right-3 top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-midnight/60 text-ivory ring-1 ring-ivory/15 backdrop-blur-md transition hover:bg-midnight/80 hover:ring-gold/40 disabled:opacity-0 sm:grid sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
            >
              <ChevronRight className="size-5" />
            </button>
            <div className="absolute inset-x-0 bottom-2 flex justify-center">
              {photos.map((_, i) => (
                // 32px hit area around a small visual dot.
                <button key={i} onClick={() => goTo(i)} aria-label={`Photo ${i + 1}`} aria-current={active === i || undefined} className="grid h-8 min-w-6 place-items-center px-1">
                  <span className={cn("block h-1.5 rounded-full transition-all", active === i ? "w-7 bg-gold" : "w-1.5 bg-ivory/55")} />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      {many && (
        <div className="no-scrollbar mt-3 hidden gap-2.5 overflow-x-auto p-0.5 sm:flex">
          {photos.map((src, i) => (
            <button
              key={i}
              onClick={() => goTo(i)}
              aria-label={`Show photo ${i + 1}`}
              className={cn("shrink-0 overflow-hidden rounded-xl ring-2 transition", active === i ? "ring-gold" : "ring-transparent opacity-60 hover:opacity-100")}
            >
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
    <section className="mt-8">
      <h2 className="eyebrow mb-3 flex items-center gap-2">
        {icon}
        {title}
        <span className="h-px flex-1 bg-gradient-to-r from-gold/25 to-transparent" aria-hidden />
      </h2>
      {children}
    </section>
  );
}

function Chips({ items, tone }: { items: string[]; tone?: "rose" }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((i) => (
        <span key={i} className={cn("rounded-full px-3.5 py-1.5 text-sm ring-1", tone === "rose" ? "bg-rose/10 text-ivory ring-rose/30" : "bg-ivory/[0.05] text-ivory/85 ring-ivory/10")}>{i}</span>
      ))}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:gap-14">
      <Skeleton className="aspect-[4/5] rounded-[1.75rem]" />
      <div className="space-y-4">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-44 w-full rounded-[1.4rem]" />
        <Skeleton className="h-24 w-full" />
      </div>
    </div>
  );
}
