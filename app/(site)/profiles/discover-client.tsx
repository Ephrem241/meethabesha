"use client";

import { usePaginatedQuery, useQuery } from "convex/react";
import { BadgeCheck, LayoutGrid, Layers, Lock, Search, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ProfileCard, ProfileCardSkeleton } from "@/components/profile/profile-card";
import { SwipeDeck } from "@/components/profile/swipe-deck";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { describeAccess } from "@/convex/lib/tiers";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";
import { useViewer } from "@/hooks/use-viewer";
import { cn } from "@/lib/utils";
import { type DiscoverInitialData, type FilterOptions, INITIAL_PAGE_SIZE } from "./shared";

type Filters = {
  city: string;
  gender: string;
  minAge: string;
  maxAge: string;
  verifiedOnly: boolean;
  interests: string[];
  datingIntentions: string[];
  languages: string[];
};

const EMPTY: Filters = { city: "", gender: "", minAge: "", maxAge: "", verifiedOnly: false, interests: [], datingIntentions: [], languages: [] };

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function DiscoverClient({ initial }: { initial?: DiscoverInitialData }) {
  const params = useSearchParams();
  const [mode, setMode] = useState<"grid" | "swipe">(params.get("mode") === "swipe" ? "swipe" : "grid");
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [filters, setFilters] = useState<Filters>({ ...EMPTY, city: params.get("city") ?? "" });
  const [sheetOpen, setSheetOpen] = useState(false);
  const debouncedSearch = useDebounced(search);
  const { viewer, isLoading: viewerLoading, isAuthenticated } = useViewer();
  const canAdvanced = !!viewer?.subscription?.advancedFilters;
  // Without a plan, discovery only shows the free samples; search and filters are for members.
  const locked = !viewerLoading && !viewer?.isStaff && !viewer?.subscription;
  const showControls = !viewerLoading && !locked;
  const totalCount = useQuery(api.profiles.publishedCount, locked ? {} : "skip");
  const liveOptions = useQuery(api.profiles.filterOptions, {});
  const options = liveOptions ?? initial?.options;
  const favs = useQuery(api.favorites.myIds, {});
  const favSet = useMemo(() => new Set<string>(favs ?? []), [favs]);

  useEffect(() => {
    const sp = new URLSearchParams();
    if (debouncedSearch) sp.set("q", debouncedSearch);
    if (filters.city) sp.set("city", filters.city);
    if (mode === "swipe") sp.set("mode", "swipe");
    // Shallow URL update (no server re-render): results come from the live query, so a
    // router.replace here would refetch the server page on every debounced keystroke.
    const url = `/profiles${sp.size ? `?${sp}` : ""}`;
    if (url !== window.location.pathname + window.location.search) window.history.replaceState(null, "", url);
  }, [debouncedSearch, filters.city, mode]);

  const args = {
    search: debouncedSearch || undefined,
    city: filters.city || undefined,
    gender: filters.gender || undefined,
    minAge: filters.minAge ? Number(filters.minAge) : undefined,
    maxAge: filters.maxAge ? Number(filters.maxAge) : undefined,
    verifiedOnly: filters.verifiedOnly || undefined,
    ...(canAdvanced
      ? {
          interests: filters.interests.length ? filters.interests : undefined,
          datingIntentions: filters.datingIntentions.length ? filters.datingIntentions : undefined,
          languages: filters.languages.length ? filters.languages : undefined,
        }
      : {}),
  };
  const live = usePaginatedQuery(api.profiles.discover, args, { initialNumItems: INITIAL_PAGE_SIZE });
  // Until the live query's first page arrives, show the server-rendered page — but only while the
  // query is still the one the server ran (URL search + city, no other filters). The server page is
  // anonymous (free samples), so signed-in members wait for their own results instead.
  const matchesInitial =
    !!initial &&
    !isAuthenticated &&
    debouncedSearch === initial.search &&
    filters.city === initial.city &&
    !filters.gender && !filters.minAge && !filters.maxAge && !filters.verifiedOnly &&
    !(canAdvanced && (filters.interests.length || filters.datingIntentions.length || filters.languages.length));
  const useInitial = live.status === "LoadingFirstPage" && matchesInitial;
  const results = useInitial ? initial.profiles : live.results;
  const status = useInitial ? (initial.isDone ? "Exhausted" : "CanLoadMore") : live.status;
  const { loadMore } = live;
  // Full photos for the profiles the member's tier covers (the server decides which).
  const originals = useAuthorizedPhotos(results.map((p) => p._id));

  // Some pages can be sparse after server-side filtering; keep filling the first screen.
  useEffect(() => {
    if (status === "CanLoadMore" && results.length < 12) loadMore(12);
  }, [status, results.length, loadMore]);

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mode !== "grid" || !sentinel.current) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && status === "CanLoadMore") loadMore(12);
    }, { rootMargin: "600px" });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [mode, status, loadMore]);

  const activeCount =
    (filters.city ? 1 : 0) + (filters.gender ? 1 : 0) + (filters.minAge || filters.maxAge ? 1 : 0) + (filters.verifiedOnly ? 1 : 0) +
    (canAdvanced ? filters.interests.length + filters.datingIntentions.length + filters.languages.length : 0);

  const filterPanel = (
    <FilterPanel filters={filters} setFilters={setFilters} options={options} canAdvanced={canAdvanced} />
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl">Discover</h1>
          <p className="mt-1 text-sm text-muted">
            {viewer?.isStaff
              ? "Staff view: every published profile."
              : viewer?.subscription
                ? `Your ${viewer.subscription.planName} membership opens ${describeAccess(viewer.subscription.tier)} profiles.`
                : "Verified, consent-first profiles. Full photos and contact details open with a membership."}
          </p>
        </div>
        <div className="inline-flex self-start rounded-full bg-plum p-1 ring-1 ring-line sm:self-auto" role="tablist" aria-label="View mode">
          {([["grid", LayoutGrid, "Grid"], ["swipe", Layers, "Swipe"]] as const).map(([m, Icon, label]) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={cn("inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm transition", mode === m ? "bg-rose text-ivory" : "text-muted hover:text-ivory")}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
      </div>

      {locked && (
        <div className="mt-6 flex flex-col gap-4 rounded-[1.4rem] bg-gradient-to-br from-plum-2 via-plum to-midnight-2 p-5 ring-1 ring-line sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold/15 text-gold"><Lock className="size-5" /></span>
            <div>
              <p className="font-medium">You&apos;re viewing free sample profiles</p>
              <p className="mt-0.5 text-sm text-muted">
                Faces are blurred in previews. Become a member to see full photos and browse{" "}
                {totalCount ? `up to ${totalCount} profiles` : "every profile"}: VIP opens VIP profiles, VVIP adds VVIP, and Super VVIP opens them all.
              </p>
            </div>
          </div>
          <Button asChild className="shrink-0"><Link href="/plans">View plans</Link></Button>
        </div>
      )}

      {showControls && (
      <div className="mt-6 flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, interest or area" className="pl-10" aria-label="Search profiles" />
          {search && (
            <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" aria-label="Clear search"><X className="size-4" /></button>
          )}
        </div>
        <Button variant="secondary" onClick={() => setSheetOpen(true)} className="lg:hidden" aria-label="Filters">
          <SlidersHorizontal /> <span className="hidden sm:inline">Filters</span>
          {activeCount > 0 && <span className="grid size-5 place-items-center rounded-full bg-rose text-[11px]">{activeCount}</span>}
        </Button>
      </div>
      )}

      {/* Quick city chips */}
      {showControls && options && options.cities.length > 1 && (
        <div className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {["", ...options.cities].map((c) => (
            <button
              key={c || "all"}
              onClick={() => setFilters((f) => ({ ...f, city: c }))}
              className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm ring-1 transition", filters.city === c ? "bg-ivory text-midnight ring-ivory" : "text-ivory/80 ring-line hover:ring-ivory/30")}
            >
              {c || "All cities"}
            </button>
          ))}
        </div>
      )}

      <div className={cn("mt-6 grid gap-8", showControls && "lg:grid-cols-[260px_1fr]")}>
        {showControls && (
          <aside className="hidden lg:block">
            <div className="surface sticky top-24 p-5">{filterPanel}</div>
          </aside>
        )}
        <section aria-live="polite">
          {status === "LoadingFirstPage" ? (
            mode === "grid" ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">{Array.from({ length: 6 }).map((_, i) => <ProfileCardSkeleton key={i} />)}</div>
            ) : (
              <div className="mx-auto aspect-[3/4.2] max-w-sm animate-pulse rounded-[1.75rem] bg-ivory/[0.06]" />
            )
          ) : results.length === 0 && status === "Exhausted" && locked ? (
            <EmptyState
              icon={<Lock />}
              title="Sample profiles are on their way"
              description="Choose a membership to browse every profile it includes."
              action={<Button asChild><Link href="/plans">View plans</Link></Button>}
            />
          ) : results.length === 0 && status === "Exhausted" ? (
            <EmptyState
              icon={<Search />}
              title="No profiles match yet"
              description="Try removing a filter or searching for something else. New profiles are added regularly."
              action={<Button variant="secondary" onClick={() => { setFilters(EMPTY); setSearch(""); }}>Clear all filters</Button>}
            />
          ) : mode === "grid" ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">
                {results.map((p, i) => (
                  <ProfileCard key={p._id} profile={p} isFavorite={favSet.has(p._id)} priority={i < 4} originalUrl={originals[p._id]?.[0]} />
                ))}
                {status === "LoadingMore" && Array.from({ length: 3 }).map((_, i) => <ProfileCardSkeleton key={`s${i}`} />)}
              </div>
              <div ref={sentinel} className="h-10" />
              {status === "Exhausted" && results.length > 0 && (
                locked ? (
                  <p className="py-6 text-center text-sm text-muted">
                    That&apos;s all the free samples. <Link href="/plans" className="text-gold hover:underline">Choose a plan</Link> to see more.
                  </p>
                ) : (
                  <p className="py-6 text-center text-sm text-muted">You&apos;ve reached the end.</p>
                )
              )}
            </>
          ) : (
            <SwipeDeck profiles={results} originals={originals} favoriteIds={favSet} onNeedMore={() => loadMore(12)} canLoadMore={status === "CanLoadMore"} />
          )}
        </section>
      </div>

      <Dialog open={sheetOpen} onOpenChange={setSheetOpen}>
        <DialogContent title="Filters">
          {filterPanel}
          <div className="mt-6 flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => setFilters(EMPTY)}>Reset</Button>
            <Button className="flex-1" onClick={() => setSheetOpen(false)}>Show results</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FilterPanel({
  filters,
  setFilters,
  options,
  canAdvanced,
}: {
  filters: Filters;
  setFilters: React.Dispatch<React.SetStateAction<Filters>>;
  options: FilterOptions | undefined;
  canAdvanced: boolean;
}) {
  const toggle = (key: "interests" | "datingIntentions" | "languages", value: string) =>
    setFilters((f) => ({ ...f, [key]: f[key].includes(value) ? f[key].filter((x) => x !== value) : [...f[key], value] }));
  return (
    <div className="space-y-5">
      <div>
        <Label htmlFor="f-city">City</Label>
        <Select id="f-city" value={filters.city} onChange={(e) => setFilters((f) => ({ ...f, city: e.target.value }))}>
          <option value="">All cities</option>
          {options?.cities.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
      </div>
      {options && options.genders.length > 0 && (
        <div>
          <Label htmlFor="f-gender">Gender</Label>
          <Select id="f-gender" value={filters.gender} onChange={(e) => setFilters((f) => ({ ...f, gender: e.target.value }))}>
            <option value="">Everyone</option>
            {options.genders.map((g) => <option key={g} value={g}>{g}</option>)}
          </Select>
        </div>
      )}
      <div>
        <Label>Age</Label>
        <div className="flex items-center gap-2">
          <Input type="number" inputMode="numeric" min={18} max={99} placeholder="18" aria-label="Minimum age" value={filters.minAge} onChange={(e) => setFilters((f) => ({ ...f, minAge: e.target.value }))} />
          <span className="text-muted">–</span>
          <Input type="number" inputMode="numeric" min={18} max={99} placeholder="Any" aria-label="Maximum age" value={filters.maxAge} onChange={(e) => setFilters((f) => ({ ...f, maxAge: e.target.value }))} />
        </div>
      </div>
      <label className="flex cursor-pointer items-center justify-between rounded-xl bg-midnight/40 px-3.5 py-3 ring-1 ring-line">
        <span className="flex items-center gap-2 text-sm"><BadgeCheck className="size-4 text-success" /> Verified only</span>
        <input type="checkbox" className="size-4 accent-[#c82d69]" checked={filters.verifiedOnly} onChange={(e) => setFilters((f) => ({ ...f, verifiedOnly: e.target.checked }))} />
      </label>

      <div className="border-t border-line pt-5">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm font-medium">Advanced filters</span>
          {!canAdvanced && <Lock className="size-4 text-gold" />}
        </div>
        {canAdvanced ? (
          <div className="space-y-4">
            {([["interests", "Interests"], ["datingIntentions", "Looking for"], ["languages", "Languages"]] as const).map(([key, label]) =>
              options && options[key].length > 0 ? (
                <div key={key}>
                  <p className="mb-2 text-xs uppercase tracking-wider text-muted">{label}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {options[key].map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={filters[key].includes(v)}
                        onClick={() => toggle(key, v)}
                        className={cn("rounded-full px-3 py-1 text-xs ring-1 transition", filters[key].includes(v) ? "bg-rose/20 text-ivory ring-rose/60" : "text-ivory/75 ring-line")}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null,
            )}
          </div>
        ) : (
          <p className="text-xs leading-relaxed text-muted">
            Filter by interests, intentions and languages with a plan that includes advanced filters.{" "}
            <Link href="/plans" className="text-gold hover:underline">Compare plans</Link>
          </p>
        )}
      </div>
    </div>
  );
}
