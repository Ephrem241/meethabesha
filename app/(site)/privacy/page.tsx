import { ProsePage } from "@/components/site/prose-page";
import { RichText } from "@/components/site/rich-text";
import { pageMetadata } from "@/lib/seo";
import { getSiteTexts } from "@/lib/site-texts";

export const metadata = pageMetadata({
  title: "Privacy policy",
  description: "What we collect, how we use it, who can see contact details and photos, how long data is kept, and how to correct, remove or close your information.",
  path: "/privacy",
});

export default async function PrivacyPage() {
  const t = await getSiteTexts();
  return (
    <ProsePage eyebrow={t["privacy.eyebrow"]} title={t["privacy.title"]} updated={t["privacy.updated"]}>
      <RichText text={t["privacy.body"]} />
    </ProsePage>
  );
}
