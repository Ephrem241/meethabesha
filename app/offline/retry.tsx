"use client";

import { useEffect } from "react";

export function OfflineRetry() {
  // Come back automatically when the connection returns.
  useEffect(() => {
    const back = () => window.location.reload();
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, []);
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="mt-8 inline-flex h-12 items-center justify-center rounded-full bg-gradient-to-b from-rose-hover to-rose px-7 text-[15px] font-medium text-ivory shadow-glow ring-1 ring-inset ring-white/10"
    >
      Try again
    </button>
  );
}
