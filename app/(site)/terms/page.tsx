import { pageMetadata } from "@/lib/seo";
import { ProsePage } from "@/components/site/prose-page";
import { siteConfig } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Terms of service",
  description: "The rules for using our verified, consent-first profile directory: adults 21+ only, memberships and contact unlocks, respectful contact and account closure.",
  path: "/terms",
});

export default function TermsPage() {
  return (
    <ProsePage eyebrow="Legal" title="Terms of service" updated="31 October 2026">
      <p className="rounded-xl bg-warning/10 p-4 text-sm text-warning ring-1 ring-warning/30">These terms are a starting template and must be reviewed by a qualified lawyer before launch.</p>
      <h2>Eligibility</h2>
      <p>You must be at least 21 years old to use {siteConfig.name}.</p>
      <h2>Subscriptions & credits</h2>
      <ul>
        <li>Plans are billed per period at the price shown at checkout. Plans do not renew automatically; you renew by purchasing again.</li>
        <li>Each successful unlock of a new profile uses one contact credit. Reopening a profile you have already unlocked is free.</li>
        <li>Memberships are cumulative: VIP includes VIP profiles, VVIP includes VIP and VVIP profiles, and Super VVIP includes all profiles. Unlocked contact details are available only while you hold an active membership that includes the profile.</li>
        <li>Faces are blurred in public previews. An active membership shows the full, unblurred photos of the profiles its tier includes; access ends when the membership ends. Saving, copying or sharing photos is not allowed.</li>
        <li>Credits are valid for the current period only and reset when you renew or change plan, unless the plans page states otherwise.</li>
        <li>You pay by transfer to one of the accounts shown at checkout and upload proof of payment. A subscription activates only after our team confirms the payment. Submitting a false or reused receipt may lead to account suspension.</li>
        <li>Cancelling ends the subscription immediately and forfeits remaining credits. Refunds are handled case by case.</li>
      </ul>
      <h2>Acceptable use</h2>
      <ul>
        <li>Use contact details only to make respectful, personal contact with the person.</li>
        <li>Do not share, sell or publish contact details obtained through the platform.</li>
        <li>No harassment, threats, solicitation of money, or illegal activity.</li>
      </ul>
      <p>We may suspend accounts that break these terms.</p>
      <h2>Profiles</h2>
      <p>Profiles are created by our team with the documented consent of the people shown. We cannot guarantee any outcome from contacting someone.</p>
    </ProsePage>
  );
}
