"use client";

import { useEffect, useState } from "react";

/** Must match IMAGE_BUCKET_MS in convex/lib/imageTokens.ts. */
const BUCKET_MS = 5 * 60 * 1000;

const current = () => Math.floor(Date.now() / BUCKET_MS);

/**
 * A number that changes every 5 minutes. Passed to queries that mint
 * short-lived signed image URLs, so they are re-fetched before they expire.
 */
export function useImageBucket() {
  const [bucket, setBucket] = useState(current);
  useEffect(() => {
    const ms = (bucket + 1) * BUCKET_MS - Date.now() + 250;
    const id = setTimeout(() => setBucket(current()), Math.max(ms, 1000));
    return () => clearTimeout(id);
  }, [bucket]);
  return bucket;
}
