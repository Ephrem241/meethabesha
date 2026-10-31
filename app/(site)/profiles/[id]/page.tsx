import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { api } from "@/convex/_generated/api";
import { tryFetchQuery } from "@/lib/convex-server";
import { siteConfig } from "@/lib/site";
import { ProfileDetail } from "./profile-detail";

type Props = { params: Promise<{ id: string }> };

/** One Convex round-trip per request, shared by generateMetadata and the page. Public fields only. */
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
  // Convex answered "no such public profile": render the not-found page. Because the (site) loading
  // boundary has already streamed, Next serves this as 200 + <meta name="robots" content="noindex">.
  if (r.ok && r.value === null) notFound();
  // On success the profile is server-rendered into the HTML, then kept live on the client.
  // If Convex was unreachable from the server, the client fetches it as before.
  return <ProfileDetail id={id} initialProfile={r.ok ? r.value : undefined} />;
}
