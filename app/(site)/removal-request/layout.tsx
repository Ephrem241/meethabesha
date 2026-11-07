import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Correct or remove a profile",
  description:
    "Ask us to correct a profile, remove it or withdraw consent. No account needed; every request is reviewed by our team and the profile can be hidden while we check.",
  path: "/removal-request",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
