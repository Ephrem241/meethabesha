import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Correct or remove a profile",
  description: "Ask us to correct, remove or withdraw consent for a profile. Requests are reviewed by our team.",
  alternates: { canonical: "/removal-request" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
