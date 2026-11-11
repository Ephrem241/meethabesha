import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { PublicProfile } from "@/lib/types";

// Kept out of discover-client.tsx: values imported from a "use client" module into a server
// component become client references, not plain values.
export const INITIAL_PAGE_SIZE = 12;

export type FilterOptions = FunctionReturnType<typeof api.profiles.filterOptions>;

/** First page fetched on the server (anonymous, public fields only) so the HTML contains real profiles. */
export type DiscoverInitialData = {
  search: string;
  city: string;
  profiles: PublicProfile[];
  isDone: boolean;
  options: FilterOptions | undefined;
};

