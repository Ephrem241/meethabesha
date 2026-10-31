"use client";

import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

export function useViewer() {
  const { isLoading: authLoading, isAuthenticated } = useConvexAuth();
  const viewer = useQuery(api.users.viewer, isAuthenticated ? {} : "skip");
  const isLoading = authLoading || (isAuthenticated && viewer === undefined);
  return { viewer: viewer ?? null, isLoading, isAuthenticated };
}
