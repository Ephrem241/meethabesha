"use client";

import { domAnimation, LazyMotion, MotionConfig } from "framer-motion";
import { Toaster } from "sonner";
import type { ReactNode } from "react";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      {/* Lightweight motion features for `m.*` components; the swipe deck loads drag support itself. */}
      <LazyMotion features={domAnimation}>
        {children}
        <Toaster
          theme="dark"
          position="top-center"
          offset="calc(env(safe-area-inset-top) + 0.75rem)"
          toastOptions={{ style: { background: "#1b1421", border: "1px solid rgba(232,183,106,0.22)", color: "#fff8f7", borderRadius: "1rem" } }}
        />
      </LazyMotion>
    </MotionConfig>
  );
}
