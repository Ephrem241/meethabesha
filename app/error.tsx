"use client";

import Link from "next/link";
import { useEffect } from "react";
import { LogoMark } from "@/components/site/logo";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="grid min-h-dvh place-items-center px-4 text-center">
      <div className="max-w-md">
        <LogoMark className="mx-auto size-12" />
        <h1 className="mt-6 font-display text-3xl">Something went wrong</h1>
        <p className="mt-3 text-muted">Please try again. If the problem continues, contact support.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <button onClick={reset} className="inline-flex h-11 items-center justify-center rounded-full bg-gradient-to-b from-rose-hover to-rose px-6 text-sm font-medium shadow-glow ring-1 ring-white/10">
            Try again
          </button>
          <Link href="/" className="inline-flex h-11 items-center justify-center rounded-full bg-ivory/8 px-6 text-sm font-medium ring-1 ring-inset ring-line">
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}
