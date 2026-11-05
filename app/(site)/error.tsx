"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { LogoMark } from "@/components/site/logo";
import { Button } from "@/components/ui/button";

/** Site-level error page: renders inside the site layout so the header and navigation stay usable. */
export default function SiteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="relative grid min-h-[60dvh] place-items-center overflow-hidden px-4 py-16 text-center">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_50%_45%_at_50%_30%,rgba(200,45,105,0.15),transparent_70%)]" aria-hidden />
      <div className="relative max-w-md">
        <LogoMark className="mx-auto size-12" />
        <h1 className="mt-6 font-display text-3xl sm:text-4xl">Something went wrong</h1>
        <p className="mt-3 text-muted">
          We couldn&apos;t load this page. Please try again — if the problem continues, contact support.
        </p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Button onClick={reset}>
            <RefreshCw /> Try again
          </Button>
          <Button asChild variant="secondary">
            <Link href="/">Go home</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
