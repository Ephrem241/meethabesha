import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Correct or remove a profile",
  description:
    "Ask us to correct a profile, remove it or withdraw consent. No account needed; our team reviews every request and can hide the profile while we check.",
  path: "/removal-request",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
