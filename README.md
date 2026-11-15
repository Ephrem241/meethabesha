# Meethabesha

A mobile-first, subscription-based premium profile directory for the Ethiopian market. Admins publish consent-verified,
age-verified profiles. Visitors preview four free samples, and members buy a VIP, VVIP or Super VVIP membership to
browse more profiles, see their full photos and unlock contact details. Faces are blurred for visitors and for
profiles a member's plan doesn't include.

**Stack:** Next.js 15 · TypeScript · Tailwind CSS v4 · Convex (database, auth, storage, crons) · manual bank/Telebirr
payments with admin approval · Resend email · Vitest

## Memberships and access

There are exactly three membership tiers, and access is cumulative:

| Membership | VIP profiles | VVIP profiles | Super VVIP profiles | Contact unlocks (default) |
| --- | --- | --- | --- | --- |
| VIP | ✓ | – | – | 3 |
| VVIP | ✓ | ✓ | – | 10 |
| Super VVIP | ✓ | ✓ | ✓ | 30 |

- Admins give every profile a category (VIP, VVIP or Super VVIP). The rule lives in one place,
  `canAccessCategory` in [`convex/lib/tiers.ts`](convex/lib/tiers.ts), and every query, mutation and image request
  goes through [`convex/lib/access.ts`](convex/lib/access.ts). The UI never decides access.
- Up to 4 admin-selected profiles are free samples. Anyone can preview them.
- Membership controls which profiles are visible, how many contacts can be unlocked, and whose photos are shown
  unblurred: a member sees the originals of every profile their tier covers (see [Face blurring](#face-blurring)).
- Each unique profile costs one unlock, once per user. Repeat requests are free and never double-charge. Unlocks
  record the member's tier and the profile's category.
- Contact details are shown only while the member's current membership covers the profile. Expired or
  downgraded members keep their unlock history, and get the details back (without spending another unlock) when they
  re-subscribe.
- Super admins edit prices, durations and allowances in `/admin/plans` (one plan per tier).

## Face blurring

Visitors, and members whose tier doesn't cover a profile, only ever receive a face-blurred derivative made **on the
server**. Members with an active membership that covers the profile's category see the unblurred originals (see
"member original" tokens below).

- **Uploads:** admins upload originals only, through `/admin` or the demo seed script. Clients cannot supply a blurred
  copy. Each original is stored privately and queued for [`convex/imaging/pipeline.ts`](convex/imaging/pipeline.ts),
  a Node action.
- **Detection:** [`convex/imaging/engine.ts`](convex/imaging/engine.ts) applies EXIF orientation and scales the photo to
  at most 2048 px. It then finds every head with two open-source models running on the CPU (TensorFlow.js):
  - a MediaPipe face detector (full range), run on the whole photo and on overlapping tiles so small faces are found;
  - MoveNet MultiPose, which also finds turned heads and people in full-body shots.

  Both models are vendored in `convex/imaging/models` (regenerate with `node scripts/vendor-face-models.mjs`), so no
  photo or request ever leaves the backend.
- **Blur:** each head, from hair to chin, is smeared irreversibly, with a soft edge outside it. The body and background
  stay untouched. The output is a re-encoded JPEG with all metadata (EXIF, GPS) stripped.
- **Quarantine:** a photo is hidden until its derivative exists. If no face is found or processing fails, it is
  quarantined: hidden, with any earlier derivative deleted. An admin then places the blur by hand or blurs the whole
  photo. There is no way to publish without a server-applied blur, and quarantined photos are never served to
  anyone but staff, original or not.
- **Reprocessing:** `BLUR_VERSION` in [`convex/lib/photos.ts`](convex/lib/photos.ts) records which algorithm made each
  derivative. Bump it when the blur changes. A cron (`photos.reprocessOutdated`) then redoes every older photo, a few at
  a time, while the current versions stay live. Hand-placed blurs are kept.
- **Bulk reprocessing:** admins can reprocess everything from `/admin/profiles`. From the CLI, run
  `npx convex run photos:reprocessAll`.

Customers never receive raw storage URLs. Every photo is served by `GET <CONVEX_SITE_URL>/img?t=<token>`
([`convex/images.ts`](convex/images.ts)):

- **Preview tokens** point at a live blurred derivative. They are stable, so server rendering and link previews work.
  They stop working once the profile is unpublished, photo consent is withdrawn, or the photo is quarantined or
  replaced.
- **Member original tokens** come from the `images.originals` query, only for members whose active tier covers the
  profile. They are bound to the member, expire after 10–15 minutes, and are re-checked against the member's current
  subscription on every request, so expiry or a downgrade cuts access immediately.
- **Staff tokens** expire after 10–15 minutes. Originals need `profiles.write` (admins); moderators only see
  derivatives.

Every request is re-authorized against the live database, so revoking access takes effect immediately.

## Payments

Customers pick a plan, transfer the amount to one of the payment accounts shown at checkout, and upload a receipt
screenshot with the transaction ID. An admin or super admin reviews it in `/admin/payments` and approves (the plan
activates immediately) or rejects it with a reason the customer sees. Approval runs in a single transaction guarded by
`processedAt`, so a payment can never activate a membership twice. Nothing the customer submits activates anything on
its own. Renewing the same tier early extends from the current end date. A transaction ID can't be reused on another
payment. Super admins manage the payment accounts in `/admin/settings`; plans can't be bought until one is active.

Inside Telegram, plans are paid with **Telegram Stars** (Telegram requires Stars for digital goods sold in bots and Mini
Apps). Stars payments use the same `payments`, `subscriptions` and `contactCredits` records and the same activation
code, so tiers, allowances and billing periods are identical. Each Telegram charge id is processed once. A charge that
doesn't match its invoice is refunded automatically. Super admins set a Stars price per plan in `/admin/plans`.

## Telegram bot, Mini App and AI matchmaker

The official bot, the Mini App (`/tg`) and the AI matchmaker run on the same accounts, memberships, credits, access
rules and moderation as the website. A Telegram account is always linked to a website account (email + password, 21+
confirmed), and is identified by its numeric Telegram id, never by username. See [`docs/telegram.md`](docs/telegram.md)
for the architecture, security model, Telegram setup and the deployment checklist.

- **Bot:** `/start`, `/discover`, `/ai`, `/membership`, `/unlocks`, `/report`, `/settings`, `/help`, in English and
  Amharic. Profile and contact messages are sent as protected content.
- **Mini App:** welcome, sign-in and linking, discover ("For you" and filters), swipe, profile details and contact
  unlock, AI matchmaker, membership (Stars or website bank transfer), unlocked contacts, settings, safety and reporting.
- **AI matchmaker:** Claude with server-side tools that can only return public fields of profiles the member may
  already browse. It never sees contact details, and it can't present a profile its tools didn't return.
- **Admin:** `/admin/telegram` has analytics, linked accounts and the AI safety queue. Bot settings, webhook setup
  and AI configuration have no dashboard screen; change them from the command line (see
  [`docs/telegram.md`](docs/telegram.md#changing-bot-and-ai-settings)).

## Profile inquiries (Super VVIP concierge)

Active **Super VVIP** members can tap **Ask Admin About This Profile** on any profile they may view and open a private,
real-time conversation with the admin team about that profile. It is member↔staff only, never member↔member.

- **Who:** members need an active Super VVIP subscription, checked on the server for every create, send and upload.
  VIP and VVIP members see a short exclusivity note instead of the button. After expiry or cancellation the history
  stays readable at `/dashboard/inquiries`, but sending is disabled until the membership is active again. Staff need
  the `inquiries.manage` permission (admin and super admin, not moderators) to use `/admin/inquiries`.
- **Contacts:** inquiries never use contact credits and never unlock a profile. If a staff reply looks like it
  contains contact details and the member hasn't unlocked that profile, it is blocked unless the admin records an
  override reason. Every override (and every contact share to a member who did unlock) is audit-logged.
- **Images:** profile thumbnails are the usual face-blurred previews. Attachments are JPEG, PNG or WebP up to 5 MB,
  each used once, and served only through signed, per-viewer, expiring `/inquiry-attachment` URLs that are
  re-authorized on every request.
- **Limits:** messages can be at most 2000 characters. Rate limits are 10 new inquiries a day, 20 member messages per
  10 minutes and 20 uploads an hour per user.
- **Notifications:** live unread badges in the dashboard, header and admin nav, a toast when a reply arrives, and
  optional browser notifications (opt-in under Settings). Members get at most one email per conversation every 6
  hours, and only if a reply is still unread after 10 minutes. The `supportEmail` setting gets one email per new
  inquiry. Emails never include message text.
- **Privacy:** closing an account deletes that member's inquiries, messages and attachment files.

## Meeting requests

Members whose active membership covers a profile can **Request a meeting** at one of the times an admin made available
for that profile. Owners (who have no accounts) get a private link by **WhatsApp** and/or **Telegram** and accept,
decline or suggest another time; a suggested time needs the member's confirmation. Nothing is confirmed until both agree.

- Requests are free (no contact credit) and never reveal contact details on either side; free text with phone numbers,
  emails or handles is refused.
- Owner links are 256-bit tokens stored only as HMACs, single-decision, expiring and revocable, served from a static page
  with no-store / no-referrer / noindex headers.
- Each channel is delivered and retried independently; owners nobody can reach are flagged for admins, who can send a
  manual link. Double booking is prevented inside serializable Convex mutations.
- Members: `/dashboard/meetings`. Admins: `/admin/meetings` and the **Meeting requests** card on each profile.

Setup (WhatsApp templates, webhook, Telegram owner links, environment variables) and the security model:
[`docs/meetings.md`](docs/meetings.md).

## Installable app (PWA) and mobile layout

The site installs as an Android app: manifest (`app/manifest.ts`), PNG and maskable icons (`app/icons/[name]`),
standalone display, theme `#0d0a11`, and a service worker (`public/sw.js`, registered by
`components/pwa/pwa-provider.tsx` in production only, never inside the Telegram Mini App).

- **Caching is deliberately narrow.** The worker only caches hashed `/_next/static` files, the app icons and the
  static `/offline` page. It never touches another origin (Convex data, signed photo and attachment URLs),
  `/_next/image`, `/admin`, `/tg` or `/api`, and it never stores page HTML. So no profile, contact, payment or
  account data is ever written to the device. Offline, page loads show `/offline`.
- **Updates:** `/sw-version.js` changes with every build, so installed apps detect a new version and show a
  "Reload" toast.
- **Install:** Android/Chrome shows an install sheet from the second visit (dismissible for 30 days), and Settings
  has an "Install app" button.
- **Web push** (concierge replies only): members opt in per device under Settings. Payloads are generic ("New
  concierge reply") and never include message text. One push per burst of replies; expired subscriptions are
  removed automatically; sign-out and account closure remove the device. Needs the `VAPID_*` variables below.
- **Phones:** a floating bottom navigation (Home, Discover, Saved, Plans, Account) whose height is the `--nav-h` CSS
  variable. It hides while typing and on the full-screen concierge chat. Discover has a two-column grid and a
  full-height swipe deck; search, filters and the view mode live in the URL, and scroll position is restored when
  coming back from a profile. Profile pages have a sticky "Unlock" bar with remaining credits.
- **Photo privacy:** `ProfilePhoto` only renders this deployment's signed `/img` URLs (`lib/profile-image.ts`), and the
  image optimizer only proxies this deployment's own Convex hosts (`next.config.ts`).

## Getting started

Requires Node 20+ and a [Convex](https://convex.dev) account.

```bash
npm install
npx convex dev            # log in and create a project (writes .env.local)
npx @convex-dev/auth      # sets up auth keys
npx convex env set SITE_URL http://localhost:3000

npm run dev
```

Then seed plans and make yourself an admin:

```bash
npx convex run plans:seedDefaults
# register at /register first, then:
npx convex run users:grantRole '{"email":"you@example.com","role":"super_admin"}'
```

Finally, add a payment account (bank or Telebirr) in `/admin/settings` so plans can be bought.

Optional demo data: `npx convex run seed:demoProfiles '{"adminEmail":"you@example.com"}'`
(remove with `npx convex run seed:removeDemoData`).

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js and Convex |
| `npm test` | Run backend tests |
| `npm run typecheck` | Type-check the project |
| `npm run build` | Production build |

## Environment variables

See [`.env.example`](.env.example).

| Where | Variable | Purpose |
| --- | --- | --- |
| Next.js | `NEXT_PUBLIC_CONVEX_URL` | Convex deployment URL |
| Next.js | `NEXT_PUBLIC_SITE_URL` | Public site URL |
| Next.js | `NEXT_PUBLIC_SITE_NAME` | Brand name (optional) |
| Convex | `SITE_URL` | Frontend URL |
| Convex | `JWT_PRIVATE_KEY`, `JWKS` | Auth keys |
| Convex | `IMAGE_SIGNING_SECRET` | HMAC key for signed image URLs (recommended: 32+ random characters). If unset, a key is derived from `JWT_PRIVATE_KEY`. |
| Convex | `RESEND_API_KEY`, `EMAIL_FROM` | Email sending (payment confirmations; new-receipt alerts go to the support email set in `/admin/settings`) |
| Convex | `SITE_NAME` | Brand name in emails, bot messages and invoices (optional) |
| Convex | `TELEGRAM_BOT_TOKEN` | Bot token from @BotFather. Without it the bot, Mini App sign-in and Stars are off. |
| Convex | `TELEGRAM_BOT_USERNAME` | Bot username without `@`, for `t.me` deep links |
| Convex | `TELEGRAM_WEBHOOK_SECRET` | 16–256 characters from `A–Z a–z 0–9 _ -`. Telegram sends it with every webhook call. Without it the webhook rejects everything. |
| Convex | `ANTHROPIC_API_KEY` | AI matchmaker (Claude). Without it the matchmaker is off. |
| Convex | `MEETING_RESPONSE_TOKEN_SECRET` | 32+ random characters. Required for meeting requests (HMAC key for owner-link hashes). |
| Convex | `MEETING_RESPONSE_BASE_URL` | Base URL of owner links (optional; defaults to `SITE_URL`, must be https). |
| Convex | `WHATSAPP_*` | WhatsApp Cloud API for owner notifications: access token, phone number ID, template names and language, app secret and verify token. See [`docs/meetings.md`](docs/meetings.md#environment-variables-convex-npx-convex-env-set-name-value---prod-for-production). |
| Convex | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Web push for concierge replies (`npx web-push generate-vapid-keys`). Without them the push option is hidden. |
| Convex | `VAPID_SUBJECT` | `mailto:` contact for push services (optional; defaults to the `EMAIL_FROM` address) |

## Deployment

1. Deploy the backend with `npx convex deploy` and set the Convex variables with `npx convex env set --prod ...`.
2. Deploy the frontend (e.g. Vercel) with build command `npx convex deploy --cmd 'npm run build'` and
   `CONVEX_DEPLOY_KEY` set.
3. Seed plans, create the first super admin, set prices in `/admin/plans`, and add payment accounts in
   `/admin/settings`.
4. After upgrading an existing deployment, backfill the membership tier fields (safe to re-run):
   `npx convex run --prod migrations:backfillMembershipTiers`. Then check that every plan in `/admin/plans` shows a tier,
   and verify the age of each published profile on its admin page.
5. **After upgrading to server-side face blurring:**
   - Don't run `migrations:removeUnblurredPhotoClaims` any more: members see unblurred photos again, so plans may
     advertise them (edit plan features in `/admin/plans`).
   - Existing photos stay live and are reprocessed on the server automatically within about an hour (a cron handles
     them in batches). To start straight away, run `npx convex run --prod photos:reprocessAll`.
   - Afterwards, check `/admin/profiles` for photos marked "need review" (no face found). They stay hidden until you
     place the blur.
6. **After upgrading to discovery pins** (admins pin a profile to the top or bottom of Discover), run once:
   `npx convex run --prod migrations:backfillListRank`. It marks every existing profile as unpinned. Until it runs,
   profiles saved before the upgrade are listed after the newer ones. Safe to re-run.
6. **Telegram bot, Mini App and AI matchmaker:** follow the deployment checklist in
   [`docs/telegram.md`](docs/telegram.md#deployment-checklist). In short: set the four Convex variables above, create
   the bot and its Mini App in @BotFather (URL `https://<your-site>/tg`), run
   `npx convex run --prod telegram/admin:cliRegisterWebhook`, and set Stars prices in `/admin/plans`.
7. **Meeting requests:** set `MEETING_RESPONSE_TOKEN_SECRET` (and the WhatsApp variables once your templates are
   approved), subscribe the Meta webhook to `https://<deployment>.convex.site/whatsapp/webhook`, then enable meetings
   and set up owner channels per profile. Full checklist: [`docs/meetings.md`](docs/meetings.md).
8. **Web push (optional):** generate keys with `npx web-push generate-vapid-keys`, then
   `npx convex env set --prod VAPID_PUBLIC_KEY <public>` and `npx convex env set --prod VAPID_PRIVATE_KEY <private>`
   (optionally `VAPID_SUBJECT mailto:you@example.com`). Test the install prompt and a push on a real Android phone.
