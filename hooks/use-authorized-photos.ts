"use client";

import { useQuery } from "@/lib/rpc/react";
import { useMemo } from "react";
import { api } from "@/convex/_generated/api";
import { useImageBucket } from "./use-image-bucket";
import { useViewer } from "./use-viewer";

const EMPTY: Record<string, string[]> = {};

/**
 * Short-lived signed URLs of the unblurred ORIGINAL photos for the given
 * profiles, keyed by profile id. The server only returns profiles the viewer's
 * active membership covers; everything else keeps its face-blurred preview.
 *
 * `mainOnly` (default) fetches just each profile's main photo, for grids.
 */
export function useAuthorizedPhotos(profileIds: string[], { mainOnly = true }: { mainOnly?: boolean } = {}): Record<string, string[]> {
  const { viewer } = useViewer();
  const bucket = useImageBucket();
  const eligible = !!viewer && (!!viewer.subscription || viewer.permissions.includes("profiles.write"));
  const key = profileIds.slice(0, mainOnly ? 200 : 20).join(",");
  const ids = useMemo(() => (key ? key.split(",") : []), [key]);
  const result = useQuery(api.images.originals, eligible && ids.length > 0 ? { profileIds: ids, bucket, mainOnly } : "skip");
  return result ?? EMPTY;
}
