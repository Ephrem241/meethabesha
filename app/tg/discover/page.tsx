"use client";

import { usePaginatedQuery, useQuery } from "@/lib/rpc/react";
import { Gem, Lock, Search, SlidersHorizontal, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { TgProfileTile, TgProfileTileSkeleton } from "@/components/tg/profile-tile";
import { useAuthorizedPhotos } from "@/hooks/use-authorized-photos";
import { useTelegram } from "@/components/tg/telegram-provider";
import { TgButton, TgChip, TgEmpty, TgHeader, TgInput, TgLabel, TgSheet } from "@/components/tg/ui";
import { api } from "@/convex/_generated/api";
import { MIN_AGE } from "@/convex/lib/dates";
import { useViewer } from "@/hooks/use-viewer";
import { cn } from "@/lib/utils";

type Filters = { city: string; gender: string; minAge: string; maxAge: string; verifiedOnly: boolean; interests: string[]; intentions: string[]; languages: string[] };
const EMPTY: Filters = { city: "", gender: "", minAge: "", maxAge: "", verifiedOnly: false, interests: [], intentions: [], languages: [] };

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** 3. Discover: "For you" (ranked by saved preferences) and filtered browsing, with the website's access rules. */
export default function TgDiscover() {
  const { t, haptic } = useTelegram();
  const { viewer } = useViewer();
  const [tab, setTab] = useState<"forYou" | "browse">("forYou");
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [search, setSearch] = useState("");
  const [sheet, setSheet] = useState(false);
  const q = useDebounced(search);
  const advanced = !!viewer?.subscription?.advancedFilters;
  const locked = !viewer?.isStaff && !viewer?.subscription;
  const options = useQuery(api.profiles.filterOptions, {});
  const recommended = useQuery(api.profiles.recommended, tab === "forYou" ? { limit: 24 } : "skip");
  const browse = usePaginatedQuery(
    api.profiles.discover,
    tab === "browse"
      ? {
          search: q || undefined,
          city: filters.city || undefined,
          gender: filters.gender || undefined,
          minAge: filters.minAge ? Number(filters.minAge) : undefined,
          maxAge: filters.maxAge ? Number(filters.maxAge) : undefined,
          verifiedOnly: filters.verifiedOnly || undefined,
          ...(advanced
            ? {
                interests: filters.interests.length ? filters.interests : undefined,
                datingIntentions: filters.intentions.length ? filters.intentions : undefined,
                languages: filters.languages.length ? filters.languages : undefined,
              }
            : {}),
        }
      : "skip",
    { initialNumItems: 12 },
  );
  // Unblurred main photos for the profiles the member's tier covers (the server decides which).
  const originals = useAuthorizedPhotos(
    tab === "forYou" ? (recommended?.items ?? []).map((r) => r.profile._id) : browse.results.map((p) => p._id),
  );

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab !== "browse" || !sentinel.current) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && browse.status === "CanLoadMore" && browse.loadMore(12), { rootMargin: "500px" });
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [tab, browse]);
  // Filtering on the server can leave sparse pages: keep the first screen filled.
  useEffect(() => {
    if (tab === "browse" && browse.status === "CanLoadMore" && browse.results.length < 8) browse.loadMore(12);
  }, [tab, browse]);

  const activeCount =
    (filters.city ? 1 : 0) + (filters.gender ? 1 : 0) + (filters.minAge || filters.maxAge ? 1 : 0) + (filters.verifiedOnly ? 1 : 0) +
    (advanced ? filters.interests.length + filters.intentions.length + filters.languages.length : 0);
  const toggle = (key: "interests" | "intentions" | "languages", v: string) =>
    setFilters((f) => ({ ...f, [key]: f[key].includes(v) ? f[key].filter((x) => x !== v) : [...f[key], v] }));

  return (
    <>
      <TgHeader eyebrow={t("app.tagline")} title={t("tg.discover.title")} />

      {locked && (
        <div className="relative mb-5 overflow-hidden rounded-[1.4rem] bg-gradient-to-br from-tg-wine to-tg-burgundy p-5 text-tg-on-accent shadow-tg-lift">
          <div className="pointer-events-none absolute -right-10 -top-10 size-36 rounded-full bg-tg-gold/30 blur-2xl" aria-hidden />
          <div className="relative flex gap-3">
            <Lock className="mt-0.5 size-5 shrink-0 text-tg-gold-soft" aria-hidden />
            <p className="text-sm leading-relaxed">{t("discover.samplesOnly")}</p>
          </div>
          <TgButton asChild variant="gold" size="sm" className="relative mt-4">
            <Link href="/tg/membership"><Gem /> {t("tg.discover.viewPlans")}</Link>
          </TgButton>
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 rounded-full bg-tg-surface-2 p-1" role="tablist">
        {(["forYou", "browse"] as const).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => { setTab(k); haptic("select"); }}
            className={cn("flex items-center justify-center gap-1.5 rounded-full py-2 text-sm transition", tab === k ? "bg-tg-surface font-medium text-tg-ink shadow-tg" : "text-tg-muted")}
          >
            {k === "forYou" && <Sparkles className="size-4 text-tg-gold" aria-hidden />}
            {k === "forYou" ? t("discover.forYou") : t("discover.grid")}
          </button>
        ))}
      </div>

      {tab === "browse" && !locked && (
        <div className="mb-4 flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-tg-muted" aria-hidden />
            <TgInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("discover.searchPlaceholder")} className="pl-11 pr-10" aria-label={t("discover.searchPlaceholder")} />
            {search && (
              <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-tg-muted" aria-label={t("common.cancel")}><X className="size-4" /></button>
            )}
          </div>
          <TgButton variant="outline" size="icon" onClick={() => setSheet(true)} aria-label={t("discover.filters")} className="relative">
            <SlidersHorizontal />
            {activeCount > 0 && <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-tg-burgundy text-[11px] text-tg-on-accent">{activeCount}</span>}
          </TgButton>
        </div>
      )}

      {tab === "forYou" ? (
        recommended === undefined ? (
          <Grid>{Array.from({ length: 6 }, (_, i) => <TgProfileTileSkeleton key={i} />)}</Grid>
        ) : recommended.items.length === 0 ? (
          <TgEmpty icon={<Search />} title={t("discover.empty")} />
        ) : (
          <>
            {!recommended.hasPreferences && !recommended.samplesOnly && (
              <Link href="/tg/me#preferences" className="mb-4 block rounded-2xl bg-tg-gold/10 px-4 py-3 text-sm text-tg-ink-2">{t("tg.discover.setPrefs")}</Link>
            )}
            <Grid>
              {recommended.items.map((r, i) => (
                <TgProfileTile key={r.profile._id} profile={r.profile} originalUrl={originals[r.profile._id]?.[0]} reason={r.reasons.slice(0, 2).join(" · ") || undefined} priority={i < 4} />
              ))}
            </Grid>
          </>
        )
      ) : browse.status === "LoadingFirstPage" ? (
        <Grid>{Array.from({ length: 6 }, (_, i) => <TgProfileTileSkeleton key={i} />)}</Grid>
      ) : browse.results.length === 0 && browse.status === "Exhausted" ? (
        <TgEmpty icon={<Search />} title={t("discover.empty")} action={activeCount || search ? <TgButton variant="outline" onClick={() => { setFilters(EMPTY); setSearch(""); }}>{t("discover.resetFilters")}</TgButton> : undefined} />
      ) : (
        <>
          <Grid>
            {browse.results.map((p, i) => <TgProfileTile key={p._id} profile={p} priority={i < 4} originalUrl={originals[p._id]?.[0]} />)}
            {browse.status === "LoadingMore" && Array.from({ length: 2 }, (_, i) => <TgProfileTileSkeleton key={`m${i}`} />)}
          </Grid>
          <div ref={sentinel} className="h-8" />
          {browse.status === "Exhausted" && <p className="py-4 text-center text-sm text-tg-muted">{t("discover.end")}</p>}
        </>
      )}

      <TgSheet open={sheet} onOpenChange={setSheet} title={t("discover.filters")}>
        <div className="space-y-5">
          {options && options.cities.length > 0 && (
            <div>
              <TgLabel>{t("discover.filterCity")}</TgLabel>
              <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
                {["", ...options.cities].map((c) => (
                  <TgChip key={c || "all"} active={filters.city === c} onClick={() => setFilters((f) => ({ ...f, city: c }))}>{c || t("discover.anyCity")}</TgChip>
                ))}
              </div>
            </div>
          )}
          {options && options.genders.length > 0 && (
            <div>
              <TgLabel>{t("tg.discover.gender")}</TgLabel>
              <div className="flex flex-wrap gap-2">
                {["", ...options.genders].map((g) => (
                  <TgChip key={g || "all"} active={filters.gender === g} onClick={() => setFilters((f) => ({ ...f, gender: g }))}>{g || t("tg.discover.anyone")}</TgChip>
                ))}
              </div>
            </div>
          )}
          <div>
            <TgLabel>{t("discover.filterAge")}</TgLabel>
            <div className="flex items-center gap-2">
              <TgInput type="number" inputMode="numeric" min={MIN_AGE} max={99} placeholder={String(MIN_AGE)} aria-label={t("tg.discover.minAge")} value={filters.minAge} onChange={(e) => setFilters((f) => ({ ...f, minAge: e.target.value }))} />
              <span className="text-tg-muted">–</span>
              <TgInput type="number" inputMode="numeric" min={MIN_AGE} max={99} placeholder={t("tg.discover.maxAge")} aria-label={t("tg.discover.maxAge")} value={filters.maxAge} onChange={(e) => setFilters((f) => ({ ...f, maxAge: e.target.value }))} />
            </div>
          </div>
          <label className="flex items-center justify-between rounded-2xl bg-tg-surface px-4 py-3 ring-1 ring-tg-line">
            <span className="text-sm">{t("tg.discover.verifiedOnly")}</span>
            <input type="checkbox" className="size-4 accent-[#7a1f3d]" checked={filters.verifiedOnly} onChange={(e) => setFilters((f) => ({ ...f, verifiedOnly: e.target.checked }))} />
          </label>
          {advanced ? (
            ([["interests", "tg.discover.interests", options?.interests], ["intentions", "discover.filterIntention", options?.datingIntentions], ["languages", "tg.discover.languages", options?.languages]] as const).map(
              ([key, label, values]) =>
                values && values.length > 0 ? (
                  <div key={key}>
                    <TgLabel>{t(label)}</TgLabel>
                    <div className="flex flex-wrap gap-2">
                      {values.map((v) => <TgChip key={v} active={filters[key].includes(v)} onClick={() => toggle(key, v)}>{v}</TgChip>)}
                    </div>
                  </div>
                ) : null,
            )
          ) : (
            <p className="flex gap-2 rounded-2xl bg-tg-gold/10 px-4 py-3 text-sm text-tg-ink-2"><Lock className="mt-0.5 size-4 shrink-0 text-tg-gold" aria-hidden /> {t("discover.advancedLocked")}</p>
          )}
          <div className="flex gap-2 pt-1">
            <TgButton variant="ghost" className="flex-1" onClick={() => setFilters(EMPTY)}>{t("discover.resetFilters")}</TgButton>
            <TgButton className="flex-1" onClick={() => setSheet(false)}>{t("tg.discover.apply")}</TgButton>
          </div>
        </div>
      </TgSheet>
    </>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-3">{children}</div>;
}
