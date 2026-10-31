import type { Metadata } from "next";
import { api } from "@/convex/_generated/api";
import { safeFetchQuery } from "@/lib/convex-server";
import { siteConfig } from "@/lib/site";
import { ProfileDetail } from "./profile-detail";

type Props = { params: Promise<{ id: string }> };

// Metadata uses ONLY public fields (name, age, city). Never contact details.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const p = await safeFetchQuery(api.profiles.get, { id });
  if (!p) return { title: "Profile", robots: { index: false } };
  const title = `${p.displayName}, ${p.age} · ${p.city}`;
  const description = `Meet ${p.displayName} from ${p.city} on ${siteConfig.name}.${p.verified ? " Verified profile." : ""}`;
  return {
    title,
    description,
    alternates: { canonical: `/profiles/${p._id}` },
    openGraph: { title, description, images: p.photoUrls[0] ? [{ url: p.photoUrls[0] }] : undefined },
  };
}

export default async function ProfilePage({ params }: Props) {
  const { id } = await params;
  return <ProfileDetail id={id} />;
}
