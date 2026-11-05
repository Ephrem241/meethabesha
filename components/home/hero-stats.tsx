"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Stats strip under the hero. Every number comes from an existing public query;
 * a stat that is still loading or zero is left out rather than faked.
 */
export function HeroStats() {
  const profiles = useQuery(api.profiles.publishedCount, {});
  const options = useQuery(api.profiles.filterOptions, {});
  const plans = useQuery(api.plans.listActive, {});
  const loading = profiles === undefined || options === undefined || plans === undefined;

  const stats = [
    { value: profiles, label: "Profiles" },
    { value: options?.cities.length, label: options?.cities.length === 1 ? "City" : "Cities" },
    { value: plans?.length, label: "Membership levels" },
  ].filter((s): s is { value: number; label: string } => typeof s.value === "number" && s.value > 0);

  return (
    <dl className="flex flex-wrap gap-px overflow-hidden rounded-2xl bg-ivory/[0.07] ring-1 ring-line">
      {loading
        ? [0, 1, 2].map((i) => (
            <div key={i} className="min-w-[45%] flex-1 bg-midnight px-4 py-4 sm:min-w-0">
              <div className="shimmer h-7 w-12 rounded-md" />
              <div className="shimmer mt-2 h-3 w-16 rounded" />
            </div>
          ))
        : stats.map((s) => <Stat key={s.label} value={s.value.toLocaleString("en-US")} label={s.label} />)}
      <Stat value="18+" label="Consent verified" />
    </dl>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex min-w-[45%] flex-1 flex-col-reverse bg-midnight px-4 py-4 sm:min-w-0">
      <dt className="mt-1 text-[11px] font-medium uppercase tracking-[0.14em] text-muted">{label}</dt>
      <dd className="text-gradient-gold font-display text-2xl sm:text-[1.75rem]">{value}</dd>
    </div>
  );
}
