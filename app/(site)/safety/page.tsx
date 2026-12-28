import { ProsePage } from "@/components/site/prose-page";
import { RichText } from "@/components/site/rich-text";
import { pageMetadata } from "@/lib/seo";
import { getSiteTexts } from "@/lib/site-texts";

export const metadata = pageMetadata({
  title: "Safety & consent",
  description: "How we verify every profile, record documented consent, keep faces blurred and protect contact details, plus how to report a profile or ask for its removal.",
  path: "/safety",
});

export default async function SafetyPage() {
  const t = await getSiteTexts();
  return (
    <ProsePage eyebrow={t["safety.eyebrow"]} title={t["safety.title"]}>
      <RichText text={t["safety.body"]} />
    </ProsePage>
  );
}
