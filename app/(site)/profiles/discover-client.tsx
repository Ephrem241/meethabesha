"use client";

import { usePaginatedQuery, useQuery } from "convex/react";
import { BadgeCheck, Gem, LayoutGrid, Layers, Lock, Search, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ProfileCard, ProfileCardSkeleton } from "@/components/profile/profile-card";
import { SwipeDeck } from "@/components/profile/swipe-deck";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/misc";
import { api } from "@/convex/_generated/api";
import { MIN_AGE } from "@/convex/lib/dates";
import { describeAccess } from "@/convex/lib/tiers";
import { useViewer } from "@/hooks/use-viewer";
import {
  activeFilterCount,
  type DiscoverFilters as Filters,
  type DiscoverMode,
  EMPTY_FILTERS as EMPTY,
  parseDiscoverParams,
  serializeDiscoverParams,
} from "@/lib/discover-params";
import { cn } from "@/lib/utils";
import { type DiscoverInitialData, type FilterOptions, INITIAL_PAGE_SIZE } from "./shared";

const MODE_KEY = "discover-mode";
const RESTORE_KEY = "discover-restore";
const MAX_RESTORE = 96;

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

type Restore = { url: string; count: number; y: number };

function readRestore(): Restore | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(RESTORE_KEY) ?? "null") as Restore | null;
    return r && r.url === window.location.pathname + window.location.search ? r : null;
  } catch {
    return null;
  }
}

export function DiscoverClient({ initial }: { initial?: DiscoverInitialData }) {
  const params = useSearchParams();
  const fromUrl = useMemo(() => parseDiscoverParams(new URLSearchParams(params.toString())), [params]);
  const [mode, setModeState] = useState<DiscoverMode>(fromUrl.mode ?? "grid");
  const [search, setSearch] = useState(fromUrl.search);
  const [filters, setFilters] = useState<Filters>(fromUrl.filters);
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

  // Remembered view mode (the URL wins when it names one). Read after mount to keep hydration stable.
  useEffect(() => {
    if (fromUrl.mode) return;
    try {
      const saved = localStorage.getItem(MODE_KEY);
      if (saved === "swipe" || saved === "grid") setModeState(saved);
    } catch {
      // storage unavailable
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setMode = (m: DiscoverMode) => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      // storage unavailable
    }
  };

  useEffect(() => {
    const qs = serializeDiscoverParams({ search: debouncedSearch, mode, filters });
    // Shallow URL update (no server re-render): results come from the live query, so a
    // router.replace here would refetch the server page on every debounced keystroke.
    const url = `/profiles${qs ? `?${qs}` : ""}`;
    if (url !== window.location.pathname + window.location.search) window.history.replaceState(null, "", url);
  }, [debouncedSearch, filters, mode]);

  // Coming back from a profile: reload as many results as were shown, then restore the scroll position.
  const restore = useRef<Restore | null>(null);
  const [initialNumItems] = useState(() => {
    if (typeof window === "undefined") return INITIAL_PAGE_SIZE;
    restore.current = readRestore();
    return Math.min(Math.max(restore.current?.count ?? INITIAL_PAGE_SIZE, INITIAL_PAGE_SIZE), MAX_RESTORE);
  });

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
  const live = usePaginatedQuery(api.profiles.discover, args, { initialNumItems });
  // Until the live query's first page arrives, show the server-rendered page — but only while the
  // query is still the one the server ran (URL search + city, no other filters). The server page is
  // anonymous (free samples), so signed-in members wait for their own results instead.
  const matchesInitial =
    !!initial &&
    !isAuthenticated &&
    debouncedSearch === initial.search &&
    filters.city === initial.city &&
    !filters.gender &&
    !filters.minAge &&
    !filters.maxAge &&
    !filters.verifiedOnly &&
    !(canAdvanced && (filters.interests.length || filters.datingIntentions.length || filters.languages.length));
  const useInitial = live.status === "LoadingFirstPage" && matchesInitial;
  const results = useInitial ? initial.profiles : live.results;
  const status = useInitial ? (initial.isDone ? "Exhausted" : "CanLoadMore") : live.status;
  const { loadMore } = live;

  // Some pages can be sparse after server-side filtering; keep filling the first screen.
  useEffect(() => {
    if (status === "CanLoadMore" && results.length < 12) loadMore(12);
  }, [status, results.length, loadMore]);

  useLayoutEffect(() => {
    const r = restore.current;
    if (!r || mode !== "grid" || status === "LoadingFirstPage") return;
    if (results.length >= Math.min(r.count, MAX_RESTORE) || status === "Exhausted") {
      window.scrollTo({ top: r.y, behavior: "instant" as ScrollBehavior });
      restore.current = null;
    }
  }, [results.length, status, mode]);

  // Remember what's on screen so back-navigation can restore it.
  useEffect(() => {
    if (mode !== "grid") return;
    let raf = 0;
    const save = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        try {
          sessionStorage.setItem(
            RESTORE_KEY,
            JSON.stringify({ url: window.location.pathname + window.location.search, count: results.length, y: Math.round(window.scrollY) } satisfies Restore),
          );
        } catch {
          // storage unavailable
        }
      });
    };
    window.addEventListener("scroll", save, { passive: true });
    window.addEventListener("pagehide", save);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", save);
      window.removeEventListener("pagehide", save);
    };
  }, [mode, results.length]);

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mode !== "grid" || !sentinel.current) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && status === "CanLoadMore") loadMore(12);
      },
      { rootMargin: "600px" },
    );
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [mode, status, loadMore]);

  const activeCount = activeFilterCount(filters, canAdvanced);
  const swipe = mode === "swipe";

  // Four columns on large screens when there's no filter sidebar (free samples view).
  const gridClass = cn("grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5", !showControls && "lg:grid-cols-4");

  const filterPanel = <FilterPanel filters={filters} setFilters={setFilters} options={options} canAdvanced={canAdvanced} />;

  return (
    <div className="relative">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_60%_100%_at_50%_0%,rgba(200,45,105,0.16),transparent_70%)]" aria-hidden />
      <div
        className={cn("relative mx-auto max-w-7xl px-4 sm:px-6 sm:py-10", swipe ? "py-3 md:py-6" : "py-5")}
        // Height taken above the swipe deck on phones: the toolbar for members; toggle + one-line banner for visitors.
        style={{ "--swipe-offset": locked ? "8.75rem" : "4.75rem" } as React.CSSProperties}
      >
        {/* Heading. In swipe mode on phones it gives way to the full-height deck. */}
        <div className={cn("flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between", swipe && showControls && "max-md:hidden")}>
          <div className={cn("min-w-0", swipe && "max-md:hidden")}>
            <p className="eyebrow">Verified profiles</p>
            <h1 className="mt-1.5 font-display text-[2.1rem] leading-tight sm:mt-2 sm:text-5xl">Discover</h1>
            <p className={cn("mt-1.5 max-w-2xl text-sm leading-relaxed text-muted sm:mt-2 sm:text-base", swipe && "max-md:hidden")}>
              {viewer?.isStaff
                ? "Staff view: every published profile."
                : viewer?.subscription
                  ? `Your ${viewer.subscription.planName} membership opens ${describeAccess(viewer.subscription.tier)} profiles.`
                  : "Verified, consent-first profiles with faces blurred. Contact details open with a membership."}
            </p>
          </div>
          <ModeToggle mode={mode} setMode={setMode} className={cn("self-start sm:self-auto", showControls && "max-md:hidden")} />
        </div>

        {locked && (
          <div
            className={cn(
              "hairline-gold relative mt-5 flex flex-col gap-4 overflow-hidden rounded-[1.5rem] bg-gradient-to-br from-plum-2 via-plum to-midnight-2 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6",
              // Swipe on phones: a single compact row.
              swipe && "max-md:mt-3 max-md:flex-row max-md:items-center max-md:gap-3 max-md:rounded-2xl max-md:p-3",
            )}
          >
            <div className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-gold/10 blur-3xl" aria-hidden />
            <div className={cn("relative flex gap-4", swipe && "max-md:min-w-0 max-md:flex-1 max-md:items-center max-md:gap-3")}>
              <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl bg-gold/15 text-gold ring-1 ring-gold/30", swipe && "max-md:size-9 max-md:rounded-xl")}>
                <Lock className="size-5" />
              </span>
              <div className="min-w-0">
                <p className={cn("font-display text-lg", swipe && "max-md:truncate max-md:text-base")}>
                  {swipe ? <span className="md:hidden">Free samples only</span> : null}
                  <span className={cn(swipe && "max-md:hidden")}>You&apos;re viewing free sample profiles</span>
                </p>
                <p className={cn("mt-1 text-sm leading-relaxed text-muted", swipe && "max-md:hidden")}>
                  Become a member to browse {totalCount ? `up to ${totalCount} profiles` : "every profile"} and unlock contacts: VIP opens VIP profiles, VVIP adds VVIP, and Super VVIP opens them all. Faces stay blurred in every photo, for everyone.
                </p>
              </div>
            </div>
            <Button asChild className={cn("relative shrink-0", swipe && "max-md:h-11 max-md:px-4")}>
              <Link href="/plans">
                <Gem /> View plans
              </Link>
            </Button>
          </div>
        )}

        {/* Toolbar: search, filters and (phones) the view toggle in one sticky row; city chips below. */}
        {showControls && (
          <div
            className={cn(
              "relative z-30 -mx-4 px-4 py-2.5 max-lg:glass max-lg:sticky max-lg:top-[calc(var(--header-h)+1px+env(safe-area-inset-top))] sm:-mx-6 sm:px-6 lg:mx-0 lg:mt-6 lg:px-0 lg:py-0",
              swipe ? "max-md:mt-0 md:mt-6" : "mt-4",
            )}
          >
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-gold" aria-hidden />
                <Input
                  type="search"
                  enterKeyHint="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, interest or area"
                  className="h-12 rounded-full pl-11 pr-11"
                  aria-label="Search profiles"
                />
                {search && (
                  <button
                    onClick={() => setSearch("")}
                    className="absolute right-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-ivory"
                    aria-label="Clear search"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>
              <Button variant="secondary" onClick={() => setSheetOpen(true)} className="relative h-12 shrink-0 px-4 lg:hidden" aria-label={`Filters${activeCount ? `, ${activeCount} active` : ""}`}>
                <SlidersHorizontal /> <span className="hidden sm:inline">Filters</span>
                {activeCount > 0 && <span className="grid size-5 place-items-center rounded-full bg-rose text-[11px]">{activeCount}</span>}
              </Button>
              <ModeToggle mode={mode} setMode={setMode} compact className="md:hidden" />
            </div>

            {/* Quick city chips (hidden in swipe mode on phones to give the deck room). */}
            {options && options.cities.length > 1 && (
              <div className={cn("no-scrollbar -mx-4 mt-2.5 flex snap-x gap-2 overflow-x-auto scroll-px-4 px-4 sm:mx-0 sm:px-0 lg:mt-4", swipe && "max-md:hidden")}>
                {["", ...options.cities].map((c) => (
                  <button
                    key={c || "all"}
                    onClick={() => setFilters((f) => ({ ...f, city: c }))}
                    aria-pressed={filters.city === c}
                    className={cn(
                      "min-h-10 shrink-0 snap-start rounded-full px-4 text-sm ring-1 transition",
                      filters.city === c
                        ? "bg-gradient-to-b from-gold-soft to-gold font-medium text-midnight ring-gold"
                        : "bg-ivory/[0.03] text-ivory/75 ring-ivory/10 hover:text-ivory hover:ring-gold/40",
                    )}
                  >
                    {c || "All cities"}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className={cn("grid gap-8", swipe ? "mt-3 md:mt-6" : "mt-5 sm:mt-6", showControls && "lg:grid-cols-[270px_1fr]")}>
          {showControls && (
            <aside className="hidden lg:block">
              <div className="surface sticky top-28 p-5">
                <p className="eyebrow mb-4 flex items-center gap-2">
                  <SlidersHorizontal className="size-3.5" /> Refine
                </p>
                {filterPanel}
              </div>
            </aside>
          )}
          <section aria-live="polite" aria-busy={status === "LoadingFirstPage"} className="min-w-0">
            {status === "LoadingFirstPage" ? (
              mode === "grid" ? (
                <div className={gridClass}>{Array.from({ length: 6 }).map((_, i) => <ProfileCardSkeleton key={i} />)}</div>
              ) : (
                <div className="shimmer mx-auto rounded-[1.75rem] max-md:h-[60dvh] md:aspect-[3/4.2] md:max-w-sm" />
              )
            ) : results.length === 0 && status === "Exhausted" && locked ? (
              <EmptyState
                icon={<Lock />}
                title="Sample profiles are on their way"
                description="Choose a membership to browse every profile it includes."
                action={
                  <Button asChild>
                    <Link href="/plans">View plans</Link>
                  </Button>
                }
              />
            ) : results.length === 0 && status === "Exhausted" ? (
              <EmptyState
                icon={<Search />}
                title="No profiles match yet"
                description="Try removing a filter or searching for something else. New profiles are added regularly."
                action={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setFilters(EMPTY);
                      setSearch("");
                    }}
                  >
                    Clear all filters
                  </Button>
                }
              />
            ) : mode === "grid" ? (
              <>
                <div className={gridClass}>
                  {results.map((p, i) => (
                    // Only the first row is loaded eagerly; the rest lazy-load as they scroll in.
                    <ProfileCard key={p._id} profile={p} isFavorite={favSet.has(p._id)} priority={i < 2} />
                  ))}
                  {status === "LoadingMore" && Array.from({ length: 2 }).map((_, i) => <ProfileCardSkeleton key={`s${i}`} />)}
                </div>
                <div ref={sentinel} className="h-10" />
                {status === "Exhausted" && results.length > 0 && (
                  <div className="flex items-center gap-4 py-6">
                    <span className="h-px flex-1 bg-gradient-to-r from-transparent to-gold/30" aria-hidden />
                    {locked ? (
                      <p className="text-center text-sm text-muted">
                        That&apos;s all the free samples.{" "}
                        <Link href="/plans" className="text-gold hover:underline">
                          Choose a plan
                        </Link>{" "}
                        to see more.
                      </p>
                    ) : (
                      <p className="text-center text-sm text-muted">You&apos;ve reached the end.</p>
                    )}
                    <span className="h-px flex-1 bg-gradient-to-l from-transparent to-gold/30" aria-hidden />
                  </div>
                )}
              </>
            ) : (
              <SwipeDeck profiles={results} favoriteIds={favSet} onNeedMore={() => loadMore(12)} canLoadMore={status === "CanLoadMore"} />
            )}
          </section>
        </div>

        <Dialog open={sheetOpen} onOpenChange={setSheetOpen}>
          <DialogContent title="Filters">
            {filterPanel}
            <div className="sticky bottom-0 -mx-6 mt-6 flex gap-2 bg-plum px-6 pt-3">
              <Button variant="ghost" className="flex-1" onClick={() => setFilters(EMPTY)}>
                Reset
              </Button>
              <Button className="flex-1" onClick={() => setSheetOpen(false)}>
                Show results
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}

function ModeToggle({ mode, setMode, compact, className }: { mode: DiscoverMode; setMode: (m: DiscoverMode) => void; compact?: boolean; className?: string }) {
  return (
    <div className={cn("inline-flex shrink-0 rounded-full bg-plum/80 p-1 ring-1 ring-ivory/10", className)} role="tablist" aria-label="View mode">
      {([["grid", LayoutGrid, "Grid"], ["swipe", Layers, "Swipe"]] as const).map(([m, Icon, label]) => (
        <button
          key={m}
          role="tab"
          aria-selected={mode === m}
          aria-label={compact ? `${label} view` : undefined}
          onClick={() => setMode(m)}
          className={cn(
            "inline-flex items-center justify-center gap-2 rounded-full text-sm font-medium transition",
            compact ? "size-10" : "min-h-10 px-4",
            mode === m ? "bg-gradient-to-b from-rose-hover to-rose text-ivory shadow-glow" : "text-muted hover:text-ivory",
          )}
        >
          <Icon className="size-4" aria-hidden /> {!compact && label}
        </button>
      ))}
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
          {options?.cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
      </div>
      {options && options.genders.length > 0 && (
        <div>
          <Label htmlFor="f-gender">Gender</Label>
          <Select id="f-gender" value={filters.gender} onChange={(e) => setFilters((f) => ({ ...f, gender: e.target.value }))}>
            <option value="">Everyone</option>
            {options.genders.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </Select>
        </div>
      )}
      <div>
        <Label>Age</Label>
        <div className="flex items-center gap-2">
          <Input type="number" inputMode="numeric" min={MIN_AGE} max={99} placeholder={String(MIN_AGE)} aria-label="Minimum age" value={filters.minAge} onChange={(e) => setFilters((f) => ({ ...f, minAge: e.target.value }))} />
          <span className="text-muted">–</span>
          <Input type="number" inputMode="numeric" min={MIN_AGE} max={99} placeholder="Any" aria-label="Maximum age" value={filters.maxAge} onChange={(e) => setFilters((f) => ({ ...f, maxAge: e.target.value }))} />
        </div>
      </div>
      <label className="flex min-h-12 cursor-pointer items-center justify-between rounded-xl bg-midnight/40 px-3.5 ring-1 ring-line">
        <span className="flex items-center gap-2 text-sm">
          <BadgeCheck className="size-4 text-success" /> Verified only
        </span>
        <input type="checkbox" className="size-5 accent-[#c82d69]" checked={filters.verifiedOnly} onChange={(e) => setFilters((f) => ({ ...f, verifiedOnly: e.target.checked }))} />
      </label>

      <div className="border-t border-line pt-5">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-sm font-medium">Advanced filters</span>
          {!canAdvanced && <Lock className="size-4 text-gold" />}
        </div>
        {canAdvanced ? (
          <div className="space-y-4">
            {(
              [
                ["interests", "Interests"],
                ["datingIntentions", "Looking for"],
                ["languages", "Languages"],
              ] as const
            ).map(([key, label]) =>
              options && options[key].length > 0 ? (
                <div key={key}>
                  <p className="mb-2 text-xs uppercase tracking-wider text-muted">{label}</p>
                  <div className="flex flex-wrap gap-2">
                    {options[key].map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={filters[key].includes(v)}
                        onClick={() => toggle(key, v)}
                        className={cn(
                          "min-h-9 rounded-full px-3.5 text-sm ring-1 transition lg:min-h-0 lg:px-3 lg:py-1 lg:text-xs",
                          filters[key].includes(v) ? "bg-rose/20 text-ivory ring-rose/60" : "text-ivory/75 ring-line",
                        )}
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
            <Link href="/plans" className="text-gold hover:underline">
              Compare plans
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
