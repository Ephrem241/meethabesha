/**
 * Original wording of the long text pages, in the small format of lib/rich-text.ts:
 * "## " headings, "- " lists, "> " notices, **bold** and [links](/path). {site} is the site name.
 */

export const SAFETY_TEXT = `{site} is built on a simple rule: nobody appears on our platform without their documented permission, and nobody's contact details are shared without it.

## How profiles are created

- Only our administrators create and edit profiles. Members cannot upload or publish profiles.
- Before publication we record the person's consent — how it was given and when — for both their photos and their contact details.
- Every person featured is age-checked. We never publish anyone under 21.
- A **verified** badge means a moderator has checked the person's identity and profile details.

## How contact details are protected

- Phone and WhatsApp numbers are stored separately from public profile information and are never shown in search, previews or page metadata.
- They are revealed only to a signed-in member with an active subscription who unlocks that profile.
- If someone withdraws consent, their profile is taken offline and their contact details are no longer shown — even to members who unlocked them before.

## Being a respectful member

- Introduce yourself politely and accept a “no” gracefully.
- Never share someone's contact details with others.
- Meet in public places and tell a friend where you're going.
- Harassment, threats or requests for money lead to permanent suspension.

## Meeting requests

- Every meeting needs both people's agreement. A request is never confirmed just because it was sent.
- The person featured answers through a private link only they receive. Neither side's phone number or email is shared through a request.
- Meet in a busy public place or start with a video call. Arrange your own transport, tell someone you trust where you'll be, and never send money.
- If something feels wrong, cancel the request and report the profile. Our team can cancel any meeting request for safety reasons.

## Reporting & blocking

Every profile page has **Report** and **Block** options for signed-in members. Our moderation team reviews every report.

## Featured on a profile?

You can ask us to correct your information, remove your profile, or withdraw consent at any time — no account needed. [Submit a correction or removal request](/removal-request).`;

export const PRIVACY_TEXT = `> This policy is a starting template and must be reviewed by a qualified lawyer before launch.

## What we collect

- **Members:** name, email, optional phone, password (stored as a secure hash), subscriptions, payment records, unlocks, favorites, blocks and reports.
- **People featured on profiles:** the profile information and photos they agreed to publish, their contact details, and a record of their consent.
- **Payments:** the amount, status, the receipt image you upload, the transaction ID and (optionally) the sender name. Receipts are visible only to you and our payment staff. We never ask for or store bank or mobile-money PINs or passwords.
- **Meeting requests:** the requested time, meeting type, any introduction or venue suggestion you write, the answer and any note from the person featured, the status history, and delivery records for the notifications we send.
- **Notification details of people featured on profiles:** if they agree, a WhatsApp number and/or a Telegram chat used only to send them their private meeting-request links, with a record of how and when they agreed.

## How we use it

- To provide discovery, subscriptions and contact unlocking.
- To verify payments, prevent fraud and keep the platform safe.
- To send transactional emails such as password resets and payment confirmations.

## Who can see what

Public profile information and face-blurred photos are visible to visitors and members. Faces are blurred automatically on our servers before any photo is shown publicly. Original, unblurred photos are shown only to signed-in members whose active membership includes that profile, through short-lived links that stop working when the membership ends, and to authorized staff who manage profiles. Contact details are visible only to members who unlock them (while their membership includes the profile) and to authorized staff. Our staff access is role-based and recorded in audit logs.

## Meeting requests

- When a member requests a meeting, the person featured receives a private link by WhatsApp and/or Telegram. The message itself contains no details about the member.
- On the private page, the person featured sees only the member's first name, the month they joined, the requested time and type, and any introduction or venue suggestion. They never see the member's phone number or email.
- Members never see the private contact details of the person featured through a meeting request. Those are only available through a contact unlock, as described above.
- WhatsApp messages are sent through Meta's WhatsApp Business Platform and Telegram messages through Telegram's Bot API. Those providers process the message and the link to deliver it. We send WhatsApp messages only to people who agreed to receive them, and anyone can stop them by replying STOP (WhatsApp) or sending /stopmeetings (Telegram).
- Private links are stored only in a scrambled (hashed) form. They expire, work for one answer only, and can be withdrawn by our team at any time.

## Your choices

- Members can edit their details and close their account from Settings.
- People featured on profiles can request correction, removal or consent withdrawal through our removal request form.

## Retention

Closed accounts are anonymized. Payment records are retained as required for accounting. Deleted profiles have their photos and contact details erased. Closing an account cancels its meeting requests in progress and clears their messages. Introductions, venue suggestions and notes are cleared 90 days after a meeting request closes; private meeting links are deleted 30 days after they expire.

## Contact

Questions about privacy at {site}? Contact our support team using the email shown in your account.`;

export const TERMS_TEXT = `> These terms are a starting template and must be reviewed by a qualified lawyer before launch.

## Eligibility

You must be at least 21 years old to use {site}.

## Subscriptions & credits

- Plans are billed per period at the price shown at checkout. Plans do not renew automatically; you renew by purchasing again.
- Each successful unlock of a new profile uses one contact credit. Reopening a profile you have already unlocked is free.
- Memberships are cumulative: VIP includes VIP profiles, VVIP includes VIP and VVIP profiles, and Super VVIP includes all profiles. Unlocked contact details are available only while you hold an active membership that includes the profile.
- Faces are blurred in public previews. An active membership shows the full, unblurred photos of the profiles its tier includes; access ends when the membership ends. Saving, copying or sharing photos is not allowed.
- Credits are valid for the current period only and reset when you renew or change plan, unless the plans page states otherwise.
- You pay by transfer to one of the accounts shown at checkout and upload proof of payment. A subscription activates only after our team confirms the payment. Submitting a false or reused receipt may lead to account suspension.
- Cancelling ends the subscription immediately and forfeits remaining credits. Refunds are handled case by case.

## Meeting requests

- Members with an active membership that includes a profile may request a meeting at one of the times offered. Requests are free and do not use contact credits.
- A request is only an invitation. Nothing is confirmed until the person featured accepts, or until you accept a different time they suggest. They may decline or not answer, and we cannot guarantee a meeting.
- Choose public places or video meetings. Do not ask for or share home addresses, phone numbers, emails or social media handles in requests; messages containing them are refused.
- You may have a limited number of requests waiting at once. Please cancel in good time if your plans change. We may cancel requests, and suspend accounts, for safety or moderation reasons, including repeated no-shows.

## Acceptable use

- Use contact details only to make respectful, personal contact with the person.
- Do not share, sell or publish contact details obtained through the platform.
- No harassment, threats, solicitation of money, or illegal activity.

We may suspend accounts that break these terms.

## Profiles

Profiles are created by our team with the documented consent of the people shown. We cannot guarantee any outcome from contacting someone.`;
