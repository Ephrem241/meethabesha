import type { Metadata } from "next";
import { Suspense } from "react";
import { api } from "@/convex/_generated/api";
import { tryFetchQuery } from "@/lib/convex-server";
import { pageMetadata } from "@/lib/seo";
import { DiscoverClient } from "./discover-client";
import { type DiscoverInitialData, INITIAL_PAGE_SIZE } from "./shared";

export const metadata: Metadata = pageMetadata({
  title: "Discover profiles",
  description:
    "Browse verified, consent-first profiles by city, age and interests. Faces are blurred in every photo; preview free samples or choose a membership to see more.",
  path: "/profiles",
});

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

export default async function DiscoverPage({ searchParams }: Props) {
  const sp = await searchParams;
  const search = first(sp.q);
  const city = first(sp.city);
  // Anonymous, public-only fetch (i.e. the free sample profiles), so profile cards and links are in the HTML.
  // The client swaps in its live (viewer-aware) subscription as soon as it connects; members get their plan's profiles.
  const [page, options] = await Promise.all([
    tryFetchQuery(api.profiles.discover, { paginationOpts: { numItems: INITIAL_PAGE_SIZE, cursor: null }, search, city }),
    tryFetchQuery(api.profiles.filterOptions, {}),
  ]);
  const initial: DiscoverInitialData | undefined = page.ok
    ? { search: search ?? "", city: city ?? "", profiles: page.value.page, isDone: page.value.isDone, options: options.ok ? options.value : undefined }
    : undefined;
  return (
    <Suspense>
      <DiscoverClient initial={initial} />
    </Suspense>
  );
}
