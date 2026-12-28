import { ProsePage } from "@/components/site/prose-page";
import { RichText } from "@/components/site/rich-text";
import { pageMetadata } from "@/lib/seo";
import { getSiteTexts } from "@/lib/site-texts";

export const metadata = pageMetadata({
  title: "Terms of service",
  description: "The rules for using our verified, consent-first profile directory: adults 21+ only, memberships and contact unlocks, respectful contact and account closure.",
  path: "/terms",
});

export default async function TermsPage() {
  const t = await getSiteTexts();
  return (
    <ProsePage eyebrow={t["terms.eyebrow"]} title={t["terms.title"]} updated={t["terms.updated"]}>
      <RichText text={t["terms.body"]} />
    </ProsePage>
  );
}
