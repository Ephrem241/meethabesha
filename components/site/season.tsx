"use client";

import { useEffect } from "react";
import { isChristmasSeason } from "@/lib/season";

/**
 * Marks <html> during the Christmas season. Everything with `data-festive` is
 * hidden until then (app/globals.css). Checked in the browser because static
 * pages would otherwise keep the date they were built on.
 */
export function SeasonTheme() {
  useEffect(() => {
    if (isChristmasSeason()) document.documentElement.dataset.season = "christmas";
    else delete document.documentElement.dataset.season;
  }, []);
  return null;
}
