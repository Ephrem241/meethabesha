"use client";

import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import { domAnimation, LazyMotion, MotionConfig } from "framer-motion";
import { Toaster } from "sonner";
import type { ReactNode } from "react";
import { convexUrl } from "@/lib/site";

const convex = convexUrl ? new ConvexReactClient(convexUrl) : null;

export function Providers({ children }: { children: ReactNode }) {
  if (!convex) {
    return (
      <div className="mx-auto max-w-lg p-8 text-center">
        <h1 className="font-display text-2xl">Configuration required</h1>
        <p className="mt-3 text-muted">
          Set <code>NEXT_PUBLIC_CONVEX_URL</code> (run <code>npx convex dev</code>) and restart the app.
        </p>
      </div>
    );
  }
  return (
    <ConvexAuthProvider client={convex}>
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
    </ConvexAuthProvider>
  );
}
