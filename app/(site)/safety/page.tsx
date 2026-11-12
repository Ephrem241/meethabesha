import { pageMetadata } from "@/lib/seo";
import Link from "next/link";
import { ProsePage } from "@/components/site/prose-page";
import { siteConfig } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Safety & consent",
  description: "How we verify every profile, record documented consent, keep faces blurred and protect contact details, plus how to report a profile or ask for its removal.",
  path: "/safety",
});

export default function SafetyPage() {
  return (
    <ProsePage eyebrow="Trust" title="Safety & consent">
      <p>{siteConfig.name} is built on a simple rule: nobody appears on our platform without their documented permission, and nobody&apos;s contact details are shared without it.</p>
      <h2>How profiles are created</h2>
      <ul>
        <li>Only our administrators create and edit profiles. Members cannot upload or publish profiles.</li>
        <li>Before publication we record the person&apos;s consent — how it was given and when — for both their photos and their contact details.</li>
        <li>Every person featured is age-checked. We never publish anyone under 21.</li>
        <li>A <strong>verified</strong> badge means a moderator has checked the person&apos;s identity and profile details.</li>
      </ul>
      <h2>How contact details are protected</h2>
      <ul>
        <li>Phone and WhatsApp numbers are stored separately from public profile information and are never shown in search, previews or page metadata.</li>
        <li>They are revealed only to a signed-in member with an active subscription who unlocks that profile.</li>
        <li>If someone withdraws consent, their profile is taken offline and their contact details are no longer shown — even to members who unlocked them before.</li>
      </ul>
      <h2>Being a respectful member</h2>
      <ul>
        <li>Introduce yourself politely and accept a &ldquo;no&rdquo; gracefully.</li>
        <li>Never share someone&apos;s contact details with others.</li>
        <li>Meet in public places and tell a friend where you&apos;re going.</li>
        <li>Harassment, threats or requests for money lead to permanent suspension.</li>
      </ul>
      <h2>Meeting requests</h2>
      <ul>
        <li>Every meeting needs both people&apos;s agreement. A request is never confirmed just because it was sent.</li>
        <li>The person featured answers through a private link only they receive. Neither side&apos;s phone number or email is shared through a request.</li>
        <li>Meet in a busy public place or start with a video call. Arrange your own transport, tell someone you trust where you&apos;ll be, and never send money.</li>
        <li>If something feels wrong, cancel the request and report the profile. Our team can cancel any meeting request for safety reasons.</li>
      </ul>
      <h2>Reporting & blocking</h2>
      <p>Every profile page has <strong>Report</strong> and <strong>Block</strong> options for signed-in members. Our moderation team reviews every report.</p>
      <h2>Featured on a profile?</h2>
      <p>You can ask us to correct your information, remove your profile, or withdraw consent at any time — no account needed. <Link href="/removal-request">Submit a correction or removal request</Link>.</p>
    </ProsePage>
  );
}
