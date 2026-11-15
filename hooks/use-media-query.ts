"use client";

import { useCallback, useSyncExternalStore } from "react";

/** Whether a CSS media query matches. Always false during server rendering. */
export function useMediaQuery(query: string) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Phones: below the `md` breakpoint, where the bottom navigation is shown. */
export const PHONE_QUERY = "(max-width: 767.98px)";
