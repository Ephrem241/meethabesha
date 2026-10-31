import type { Metadata } from "next";
import { Suspense } from "react";
import { DiscoverClient } from "./discover-client";

export const metadata: Metadata = {
  title: "Discover profiles",
  description: "Browse verified profiles by city, age and interests.",
  alternates: { canonical: "/discover" },
};

export default function DiscoverPage() {
  return (
    <Suspense>
      <DiscoverClient />
    </Suspense>
  );
}
