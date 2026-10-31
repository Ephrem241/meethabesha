"use client";

import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error.digest ?? "client error");
  }, [error]);
  return (
    <div className="grid min-h-[70dvh] place-items-center px-4 text-center">
      <div>
        <h1 className="font-display text-3xl">Something went wrong</h1>
        <p className="mt-3 text-muted">Please try again. If the problem continues, contact support.</p>
        <button onClick={reset} className="mt-8 inline-flex h-11 items-center rounded-full bg-rose px-6 text-sm font-medium">Try again</button>
      </div>
    </div>
  );
}
