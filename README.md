# Meethabesha

A mobile-first, subscription-based premium profile directory for the Ethiopian market. Admins publish consent-verified,
age-verified profiles. Visitors preview four free samples, and members buy a VIP, VVIP or Super VVIP membership to
browse more profiles, see their full photos and unlock contact details. Faces are blurred for visitors and for
profiles a member's plan doesn't include.

**Stack:** Next.js 15 on Vercel · TypeScript · Tailwind CSS v4 · Supabase Postgres · Cloudflare R2 (photos and
uploads) · manual bank/Telebirr payments with admin approval · Resend email · Vitest

## How the backend runs

The backend code lives in [`convex/`](convex/) and is written as Convex queries, mutations and actions, but it no
longer runs on Convex (moved December 2026, see [`docs/supabase-migration.md`](docs/supabase-migration.md)). A small
runtime in [`lib/server/runtime/`](lib/server/runtime/) runs the same functions inside Next.js on Vercel:

- `ctx.db` reads and writes Supabase Postgres (tables keep Convex's names and ids).
- `ctx.storage` stores files in a private Cloudflare R2 bucket.
- `ctx.auth` is our own email/username + password sign-in (sessions in `authSessions`; old passwords still work).
- `ctx.scheduler` writes the `scheduledJobs` table. Jobs due now run right after the request; later ones run from
  `/api/cron`, which Supabase pg_cron calls every minute. The same call runs the recurring jobs declared in
  [`convex/crons.ts`](convex/crons.ts) when their interval is up (last runs in the `cronRuns` table).
- The browser calls functions through `/api/rpc` with the hooks in [`lib/rpc/react.tsx`](lib/rpc/react.tsx)
  (`useQuery`, `useMutation`, ... with the same signatures as `convex/react`).
- HTTP routes from [`convex/http.ts`](convex/http.ts) (photos, Telegram and WhatsApp webhooks) are served under `/api/h`.

The `convex` npm packages are still needed for the function definitions and types; no Convex account or deployment is.
After adding or removing a file in `convex/`, run `npm run codegen`.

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
- Admins and super admins post discounts in `/admin/discounts` (see [Discounts](#discounts)).
- Admins see how many unlocks (credits) every current member has left in `/admin/credits`, fewest first, with search and
  filters for members who are running low or have none left. They can also adjust a balance there; changes are
  audit-logged.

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
  `npm run fn -- photos:reprocessAll`.

Customers never receive raw storage URLs. Every photo is served by `GET /api/h/img?t=<token>`, which checks the
token and redirects to a short-lived R2 link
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

## Site texts

Admins and super admins edit the website's words in `/admin/texts`: the home page, FAQ, plans page introduction, footer,
and the safety, privacy and terms pages. List entries (FAQ questions, steps, reasons) can be added, reordered and
deleted, and every text can be reset to its original wording. The originals are in
[`convex/lib/siteTexts.ts`](convex/lib/siteTexts.ts); only changes are stored (in `settings`), and saving one refreshes
the cached pages. Page titles and descriptions for search engines are still set in the code.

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

## Discounts

Admins and super admins create, edit, pause and delete discounts in `/admin/discounts`. A discount has a title, a
percentage (1–90), the memberships it covers (or all) and an optional start and end. While it runs, the website, the
Telegram bot and the Mini App show the old price crossed out next to the new one, and new payments (bank, Telebirr and
Stars) are created with the lower amount. Prices are rounded to a whole Birr or Star. Discounts don't add up: the largest
one that covers a plan applies. Payments already started keep their amount, but a customer whose unfinished bank payment
is dearer than the current price gets a new one at the lower price. The rules are in
[`convex/lib/discounts.ts`](convex/lib/discounts.ts); discounts are stored in `settings`, so no migration is needed.

## Telegram bot and Mini App

The official bot and the Mini App (`/tg`) run on the same accounts, memberships, credits, access
rules and moderation as the website. A Telegram account is always linked to a website account (email + password, 21+
confirmed), and is identified by its numeric Telegram id, never by username. See [`docs/telegram.md`](docs/telegram.md)
for the architecture, security model, Telegram setup and the deployment checklist.

- **Bot:** `/start`, `/discover`, `/membership`, `/unlocks`, `/report`, `/settings`, `/help`, in English and
  Amharic. Profile and contact messages are sent as protected content.
- **Mini App:** welcome, sign-in and linking, discover ("For you" and filters), swipe, profile details and contact
  unlock, membership (Stars or website bank transfer), unlocked contacts, settings, safety and reporting.
- **Admin:** `/admin/telegram` has analytics and linked accounts. Bot settings have no dashboard screen; change
  them from the command line (see [`docs/telegram.md`](docs/telegram.md#changing-bot-settings)).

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
  manual link. Double booking is prevented inside serializable (Postgres) mutations.
- Members: `/dashboard/meetings`. Admins: `/admin/meetings` and the **Meeting requests** card on each profile.

Setup (WhatsApp templates, webhook, Telegram owner links, environment variables) and the security model:
[`docs/meetings.md`](docs/meetings.md).

## Installable app (PWA) and mobile layout

The site installs as an Android app: manifest (`app/manifest.ts`), PNG and maskable icons (`app/icons/[name]`),
standalone display, theme `#0d0a11`, and a service worker (`public/sw.js`, registered by
`components/pwa/pwa-provider.tsx` in production only, never inside the Telegram Mini App).

- **Caching is deliberately narrow.** The worker only caches hashed `/_next/static` files, the app icons and the
  static `/offline` page. It never touches another origin (R2 photo and attachment links),
  `/_next/image`, `/admin`, `/tg` or `/api`, and it never stores page HTML. So no profile, contact, payment or
  account data is ever written to the device. Offline, page loads show `/offline`.
- **Updates:** `/sw-version.js` changes with every build, so installed apps detect a new version and show a
  "Reload" toast.
- **Install:** Android/Chrome shows an install sheet a few seconds into the first visit (dismissible for 14 days),
  and Settings and the account menu have an "Install app" button.
- **Web push** (meeting request updates and concierge replies): every member can opt in per device under
  Settings → Notifications. Payloads are generic ("Meeting request update", "New concierge reply") and never
  include names or message text. One push per burst of replies; expired subscriptions are
  removed automatically; sign-out and account closure remove the device. Needs the `VAPID_*` variables below.
- **Phones:** a floating bottom navigation (Home, Discover, Saved, Plans, Account) whose height is the `--nav-h` CSS
  variable. It hides while typing and on the full-screen concierge chat. Discover has a two-column grid and a
  full-height swipe deck; search, filters and the view mode live in the URL, and scroll position is restored when
  coming back from a profile. Profile pages have a sticky "Unlock" bar with remaining credits.
- **Photo privacy:** `ProfilePhoto` only renders this deployment's signed `/img` URLs (`lib/profile-image.ts`), and the
  image optimizer only proxies this site's `/api/h/img` and R2 (`next.config.ts`).

## Getting started

Requires Node 20+, the project's Supabase database URL and the R2 keys. There is one database (production): local
runs and `npm run fn` change live data.

```bash
npm install
# .env.local: DATABASE_URL, R2_*, and the email/Telegram/push keys you need (see the table below)
# .env.development.local: SITE_URL=http://localhost:3000, CONVEX_SITE_URL=http://localhost:3000/api/h,
#                         NEXT_PUBLIC_SITE_URL=http://localhost:3000, APP_SECRET, IMAGE_SIGNING_SECRET
npm run dev
```

Run any backend function, internal ones included, with `npm run fn` (the old `npx convex run`):

```bash
npm run fn -- plans:seedDefaults
# register at /register first, then:
npm run fn -- users:grantRole '{"email":"you@example.com","role":"super_admin"}'
```

Add a payment account (bank or Telebirr) in `/admin/settings` so plans can be bought.

Optional demo data: `npm run fn -- seed:demoProfiles '{"adminEmail":"you@example.com"}'`
(remove with `npm run fn -- seed:removeDemoData`).

A brand-new database starts from the SQL files in [`supabase/migrations/`](supabase/migrations/), in order.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the site locally |
| `npm test` | Run backend and runtime tests (no database needed) |
| `npm run typecheck` | Type-check the project |
| `npm run build` | Production build |
| `npm run fn -- <module:function> '<json args>'` | Run one backend function against `DATABASE_URL` |
| `npm run codegen` | Regenerate `convex/_generated` and the runtime's module list after adding a file to `convex/` |

## Environment variables

All server variables are set in Vercel (project settings → Environment Variables, Production) and, for local runs,
in `.env.local` / `.env.development.local`. Changes on Vercel take effect after a redeploy.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Supabase Postgres, transaction pooler (port 6543) |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Cloudflare R2 bucket for photos and uploads |
| `SITE_URL` | Public site URL (`https://www.meethabesha.com`) |
| `CONVEX_SITE_URL` | Base URL of the HTTP routes: `SITE_URL` + `/api/h` (the name is kept from Convex) |
| `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SITE_NAME` | Public site URL and brand name for the browser (optional) |
| `APP_SECRET` | 32+ random characters; signs upload tokens |
| `IMAGE_SIGNING_SECRET` | 32+ random characters; HMAC key for signed image URLs |
| `CRON_SECRET` | 32+ random characters; `/api/cron` only runs for `Authorization: Bearer <CRON_SECRET>`. Must equal the Supabase Vault secret `cron_secret`. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Email sending (password resets, payment confirmations; new-receipt alerts go to the support email set in `/admin/settings`) |
| `SITE_NAME` | Brand name in emails, bot messages and invoices (optional) |
| `TELEGRAM_BOT_TOKEN` | Bot token from @BotFather. Without it the bot, Mini App sign-in and Stars are off. |
| `TELEGRAM_BOT_USERNAME` | Bot username without `@`, for `t.me` deep links |
| `TELEGRAM_WEBHOOK_SECRET` | 16–256 characters from `A–Z a–z 0–9 _ -`. Telegram sends it with every webhook call. Without it the webhook rejects everything. |
| `TELEGRAM_SUPPORT_URL` | Support link shown in the bot (optional, `https://t.me/<username>`) |
| `MEETING_RESPONSE_TOKEN_SECRET` | 32+ random characters. Required for meeting requests (HMAC key for owner-link hashes). |
| `MEETING_RESPONSE_BASE_URL` | Base URL of owner links (optional; defaults to `SITE_URL`, must be https). |
| `WHATSAPP_*` | WhatsApp Cloud API for owner notifications: access token, phone number ID, template names and language, app secret and verify token. See [`docs/meetings.md`](docs/meetings.md#environment-variables). |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Web push for meeting updates and concierge replies (`npx web-push generate-vapid-keys`). Without them the push option is hidden. |
| `VAPID_SUBJECT` | `mailto:` contact for push services (optional; defaults to the `EMAIL_FROM` address) |

## Deployment

The site is moving to Cloudflare Workers: see [`docs/cloudflare.md`](docs/cloudflare.md). Until the domain is switched,
the Vercel setup below applies.

Production is the Vercel project `meethabesha`, region `dub1` (Dublin, next to the eu-west-1 database). Pushing to
`main` deploys it; the build command is plain `npm run build`.

1. **Database changes:** add a new numbered SQL file in `supabase/migrations/` and apply it to the Supabase project
   (SQL editor or the Supabase CLI) before deploying code that needs it. A new table in `convex/schema.ts` also needs
   a number in `TABLE_NUMBERS` ([`lib/server/runtime/ids.ts`](lib/server/runtime/ids.ts)).
2. **Variables:** set them in Vercel (table above), then redeploy.
3. **Scheduler:** Supabase pg_cron calls `/api/cron` every minute (migrations `0003`/`0004`; the token is the Vault
   secret `cron_secret`). Check runs with `select * from cron.job_run_details order by start_time desc limit 5;`.
   Each call also runs the recurring jobs in [`convex/crons.ts`](convex/crons.ts) whose interval has passed
   (only `crons.interval` is supported). See when each last ran, and any error, with
   `select name, to_timestamp("lastStartedAt"/1000), "lastError" from "cronRuns";`.
4. **First setup of a fresh site:** seed plans, create the first super admin (see Getting started), set prices in
   `/admin/plans`, and add payment accounts in `/admin/settings`.
5. **Telegram bot and Mini App:** follow [`docs/telegram.md`](docs/telegram.md#deployment-checklist). The webhook is
   `https://www.meethabesha.com/api/h/telegram/webhook`; register it from `/admin/telegram` or with
   `npm run fn -- telegram/admin:cliRegisterWebhook`.
6. **Meeting requests:** set `MEETING_RESPONSE_TOKEN_SECRET` (and the WhatsApp variables once your templates are
   approved), subscribe the Meta webhook to `https://www.meethabesha.com/api/h/whatsapp/webhook`, then enable meetings
   and set up owner channels per profile. Full checklist: [`docs/meetings.md`](docs/meetings.md).
7. **Web push (optional):** generate keys with `npx web-push generate-vapid-keys`, set `VAPID_PUBLIC_KEY` and
   `VAPID_PRIVATE_KEY` (optionally `VAPID_SUBJECT=mailto:you@example.com`) in Vercel and redeploy. Test the install
   prompt and a push on a real Android phone.

One-off data migrations from the Convex days (`migrations:backfillMembershipTiers`, `migrations:backfillListRank`)
are safe to re-run if in doubt: `npm run fn -- migrations:<name>`.
