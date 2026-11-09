import { pageMetadata } from "@/lib/seo";
import { ProsePage } from "@/components/site/prose-page";
import { siteConfig } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Privacy policy",
  description: "What we collect, how we use it, who can see contact details and photos, how long data is kept, and how to correct, remove or close your information.",
  path: "/privacy",
});

export default function PrivacyPage() {
  return (
    <ProsePage eyebrow="Legal" title="Privacy policy" updated="31 October 2026">
      <p className="rounded-xl bg-warning/10 p-4 text-sm text-warning ring-1 ring-warning/30">This policy is a starting template and must be reviewed by a qualified lawyer before launch.</p>
      <h2>What we collect</h2>
      <ul>
        <li><strong>Members:</strong> name, email, optional phone, password (stored as a secure hash), subscriptions, payment records, unlocks, favorites, blocks and reports.</li>
        <li><strong>People featured on profiles:</strong> the profile information and photos they agreed to publish, their contact details, and a record of their consent.</li>
        <li><strong>Payments:</strong> the amount, status, the receipt image you upload, the transaction ID and (optionally) the sender name. Receipts are visible only to you and our payment staff. We never ask for or store bank or mobile-money PINs or passwords.</li>
      </ul>
      <h2>How we use it</h2>
      <ul>
        <li>To provide discovery, subscriptions and contact unlocking.</li>
        <li>To verify payments, prevent fraud and keep the platform safe.</li>
        <li>To send transactional emails such as password resets and payment confirmations.</li>
      </ul>
      <h2>Who can see what</h2>
      <p>Public profile information and face-blurred photos are visible to visitors and members. Faces are blurred automatically on our servers before any photo is shown publicly. Original, unblurred photos are shown only to signed-in members whose active membership includes that profile, through short-lived links that stop working when the membership ends, and to authorized staff who manage profiles. Contact details are visible only to members who unlock them (while their membership includes the profile) and to authorized staff. Our staff access is role-based and recorded in audit logs.</p>
      <h2>Your choices</h2>
      <ul>
        <li>Members can edit their details and close their account from Settings.</li>
        <li>People featured on profiles can request correction, removal or consent withdrawal through our removal request form.</li>
      </ul>
      <h2>Retention</h2>
      <p>Closed accounts are anonymized. Payment records are retained as required for accounting. Deleted profiles have their photos and contact details erased.</p>
      <h2>Contact</h2>
      <p>Questions about privacy at {siteConfig.name}? Contact our support team using the email shown in your account.</p>
    </ProsePage>
  );
}
