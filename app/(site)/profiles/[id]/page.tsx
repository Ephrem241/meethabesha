import type { Metadata } from "next";
import { cache } from "react";
import { api } from "@/convex/_generated/api";
import { tryFetchQuery } from "@/lib/convex-server";
import { siteConfig } from "@/lib/site";
import { ProfileDetail } from "./profile-detail";

type Props = { params: Promise<{ id: string }> };

/**
 * One Convex round-trip per request, shared by generateMetadata and the page. Public fields only.
 * The fetch is anonymous, so it only returns the free sample profiles.
 */
const loadProfile = cache((id: string) => tryFetchQuery(api.profiles.get, { id }));

// Metadata uses ONLY public fields (name, age, city). Never contact details.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const r = await loadProfile(id);
  const p = r.ok ? r.value : null;
  if (!p) return { title: "Profile", robots: { index: false } };
  const title = `${p.displayName}, ${p.age} · ${p.city}`;
  const description = `Meet ${p.displayName} from ${p.city} on ${siteConfig.name}.${p.verified ? " Verified profile." : ""}`;
  return {
    title,
    description,
    alternates: { canonical: `/profiles/${p._id}` },
    // Nested objects replace (not merge with) the root layout's, so restate the shared fields.
    openGraph: {
      type: "profile",
      siteName: siteConfig.name,
      url: `/profiles/${p._id}`,
      title,
      description,
      ...(p.photoUrls[0] && { images: [{ url: p.photoUrls[0], alt: p.displayName }] }),
    },
    twitter: { card: "summary_large_image", title, description, ...(p.photoUrls[0] && { images: [p.photoUrls[0]] }) },
  };
}

export default async function ProfilePage({ params }: Props) {
  const { id } = await params;
  const r = await loadProfile(id);
  // A free sample is server-rendered into the HTML, then kept live on the client. Anything else
  // (members-only, missing, or Convex unreachable) is decided by the client's signed-in query;
  // generateMetadata marks those pages noindex.
  return <ProfileDetail id={id} initialProfile={r.ok && r.value ? r.value : undefined} />;
}
