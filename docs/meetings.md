# Meeting requests

Members can ask a profile owner for a meeting at a time the owner's admin-configured availability offers. Owners have no
accounts: they answer through a private link sent by **WhatsApp** (Meta Cloud API) and/or **Telegram** (the existing
bot). Nothing is confirmed until both sides agree.

## Flow

1. **Member** (active membership whose tier covers the profile's category) opens a profile → **Request a meeting** →
   picks a day and time (`/profiles/[id]/meeting`) → meeting type, optional venue suggestion and introduction → sends.
   Status: `pending_owner_response`. No contact credit is used and no contact details are shared.
2. The server queues one notification per owner channel (WhatsApp, Telegram). Each is delivered and retried on its own.
   If no channel can reach the owner, the request is flagged **Needs help** in `/admin/meetings` and an admin creates a
   **manual link** to pass on by phone or in person.
3. **Owner** opens `/meeting/respond/<token>` and either:
   - **accepts** → the slot is re-checked → `confirmed` (`accepted` is recorded in the history);
   - **declines** → `declined`;
   - **suggests another time** → `pending_subscriber_confirmation` (the time is held on the calendar).
4. **Member** confirms or declines a suggested time (`/dashboard/meetings/[id]`). Members can cancel any open request
   (a confirmed one until it starts).
5. A cron (`meeting sweep`, every 10 minutes) expires unanswered requests, completes confirmed meetings 2 hours after
   they end, and resumes stalled notifications. Admins can record **no-show**. (Since the move from Convex this cron
   and the retention cron aren't running yet; see `docs/supabase-migration.md`.)

### Status machine (`convex/lib/meetings/status.ts`)

| From | To | By |
| --- | --- | --- |
| *(new)* | `pending_owner_response` | member |
| `pending_owner_response` | `accepted` → `confirmed` | owner (system confirms in the same transaction) |
| `pending_owner_response` | `declined` | owner |
| `pending_owner_response` | `alternative_proposed` → `pending_subscriber_confirmation` | owner (system) |
| `pending_subscriber_confirmation` | `confirmed` / `cancelled_by_subscriber` | member |
| `pending_*`, `confirmed` | `cancelled_by_subscriber` | member |
| `pending_*`, `confirmed` | `cancelled_by_admin` | admin (reason required, staff-only) |
| `pending_*` | `expired` | system (deadline, membership lapsed, profile unavailable) |
| `confirmed` | `completed` | system or admin |
| `confirmed`, `completed` | `no_show` | admin |

Anything else is rejected with `INVALID_TRANSITION`. Every change is written to `meetingAuditLogs`; admin actions also
go to the global audit log (`targetType: "meeting"`). Sending a notification never changes a status.

## Data (all new tables; nothing existing changed)

| Table | Purpose |
| --- | --- |
| `meetingAvailability` | Per profile: on/off, IANA time zone, weekly windows, blocked dates, slot length, buffer, notice, booking window, allowed types |
| `meetingOwnerChannels` | Owner's WhatsApp number + opt-in record / opt-out, Telegram chat id (+ blocked / opted out), language |
| `meetingOwnerLinkTokens` | Single-use Telegram setup links (hash only) |
| `meetingRequests` | The requests (UTC instants + the profile's zone), status, deadlines, calendar hold |
| `meetingResponseTokens` | Owner response links (HMAC only), expiry, revocation, use |
| `meetingNotifications` | One row per owner notification per channel: status, attempts, provider id, sanitized error, next retry |
| `meetingAuditLogs` | Every state change and sensitive action (no tokens, no contact details) |

Times are stored as UTC milliseconds. Availability, blocked dates and owner proposals are in the profile's IANA zone
(default `Africa/Addis_Ababa`) and converted with `Intl` (DST-aware: `convex/lib/meetings/time.ts`).

**Double booking:** every decision that books time (owner accepts or proposes, member confirms a proposal) reads the
profile's held intervals through the `by_profile_held` index range in the same mutation that writes the hold. Mutations
run in serializable Postgres transactions (retried on conflict), so two overlapping decisions cannot both commit; the loser gets `SLOT_TAKEN`. Pending
requests don't hold time; confirmed meetings and owner proposals do (plus the buffer). Taken slots are simply not offered.

## Security model

- **Authorization:** members: `requireUser` + live active subscription + `canAccessCategory` + published 21+ profile +
  meetings enabled (`convex/lib/meetings/access.ts`), re-checked when a booking is confirmed. Admins: `meetings.read` /
  `meetings.manage` (admin, super_admin); owners' numbers also need `contacts.read` / `contacts.write`.
- **Owner links:** 32 random bytes (256 bits), base64url. Only `HMAC-SHA256(MEETING_RESPONSE_TOKEN_SECRET, purpose:token)`
  is stored. Each delivery attempt mints its own link (the previous attempt's link is revoked); raw tokens never enter
  the database, scheduled-function arguments or logs. A link reaches exactly one request — the API takes no request or
  profile id. Links expire at the owner's response deadline (setting **Meeting response links expire after**, default
  72 h, capped at one hour before the meeting), allow one decision, and can be revoked or re-sent by admins.
- **Owner page:** `/meeting/respond/<token>` is rewritten to a static, token-free page; the browser reads the token,
  moves it into `sessionStorage` and removes it from the address bar. Only mutations are used (no live subscriptions).
  Headers: `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, `X-Frame-Options:
  DENY`; `robots.txt` disallows `/meeting`. Rate limits: 60 opens and 10 answers per link per hour, plus a global limit
  on failed lookups (valid links are never affected). Every link problem has a safe explanation (invalid, expired,
  revoked, already answered, closed).
- **Privacy:** owners see the member's first name and joining month only. Members never see owner contacts through
  meetings (only via the existing contact unlock). Free text that looks like a phone number, email, handle or messenger
  link is refused, so requests can't bypass contact unlocking. Notifications contain no names or details.
- **Retention:** links deleted 30 days after expiry; introductions, venue suggestions and notes cleared 90 days after
  a request closes; account closure cancels open requests and clears their text; profile deletion cancels its requests
  and erases its meeting settings and owner channels.

## WhatsApp setup (Meta WhatsApp Business Cloud API)

1. In Meta Business Manager create (or use) a **WhatsApp Business Account** and add the business **phone number**.
   Note its **Phone number ID** (not the WABA ID).
2. Create a **system user** with the `whatsapp_business_messaging` permission and generate a permanent **access token**.
3. Create two message templates, category **Utility**, language **English** (and **Amharic** if Meta offers it for
   your account). Variables must not be at the start or end of the body, so the body is static and the link goes in a
   **URL button** whose URL ends with the single variable:
   - `meeting_request` — body: *"You have a new meeting request on Meet Habesha. Please review and respond securely
     using the button below. This private link is for you only."* Button (Visit website, dynamic):
     `https://www.meethabesha.com/meeting/respond/{{1}}`, text *"Review request"*.
   - `meeting_update` — body: *"There is an update to a Meet Habesha meeting request. Open it securely using the button
     below."* Same dynamic URL, text *"View details"*.

   The URL prefix must equal `MEETING_RESPONSE_BASE_URL` (or `SITE_URL`) + `/meeting/respond/`. Wait for **Approved**.
4. Webhook: in the Meta app → WhatsApp → Configuration, callback URL `https://www.meethabesha.com/api/h/whatsapp/webhook`,
   verify token = `WHATSAPP_VERIFY_TOKEN`; subscribe to the **messages** field. Delivery receipts (`delivered`/`read` →
   **Delivered**, `failed` → **Failed**) and **STOP** replies (opt-out) arrive here; requests without a valid
   `X-Hub-Signature-256` are rejected.
5. Set the variables (below) in Vercel and redeploy, then on each profile: **Admin → Profile → Meeting requests → Owner notifications**,
   save the owner's number in international format and **record the opt-in** (how and when they agreed). WhatsApp is
   never used without a recorded opt-in, and stops automatically after an opt-out.

Retried errors: Meta's throttling/temporary codes (`130429`, `131056`, `131000`, `131016`, `2`, `4`, `80007`, …) with
backoff 1 m → 5 m → 30 m → 2 h (5 attempts). Everything else (e.g. `131026` undeliverable, `132001` template missing,
`190` token expired) fails at once and the request falls back to Telegram or the admin queue.

## Telegram setup

Uses the existing bot (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`; see `docs/telegram.md`).

1. **Admin → Profile → Meeting requests → Owner notifications → Create setup link.** The link
   (`https://t.me/<bot>?start=mo_<token>`) is shown once, works once and expires in 72 hours.
2. Send it to the owner privately (SMS, WhatsApp, in person). When they open it and press **Start**, the bot binds their
   chat (the numeric id from the authenticated webhook update — never a username) to the profile and confirms in their
   language. It never shows them member menus or plans.
3. Owners can send **/stopmeetings** at any time. Blocking the bot marks the channel blocked. A new setup link re-enables it.

Telegram reports no delivery receipts, so Telegram notifications stop at **Sent**.

## Environment variables

Set in Vercel (project → Settings → Environment Variables, Production; redeploy afterwards) and, for local runs, in
`.env.local`.

| Variable | Required | Purpose |
| --- | --- | --- |
| `MEETING_RESPONSE_TOKEN_SECRET` | **yes** | 32+ random chars (`openssl rand -base64 48`). HMAC key for link hashes. Without it meeting requests are off. Rotating it invalidates all open links. |
| `MEETING_RESPONSE_BASE_URL` | no | Base of owner links; defaults to `SITE_URL`. Must be https (localhost allowed in development). |
| `WHATSAPP_ACCESS_TOKEN` | for WhatsApp | System-user token. |
| `WHATSAPP_PHONE_NUMBER_ID` | for WhatsApp | Business phone number ID. |
| `WHATSAPP_TEMPLATE_MEETING_REQUEST` | for WhatsApp | Approved template name for new requests. |
| `WHATSAPP_TEMPLATE_MEETING_UPDATE` | for updates | Approved template name for confirmations/cancellations. |
| `WHATSAPP_TEMPLATE_LANGUAGE` | no | Template language code (default `en`). |
| `WHATSAPP_TEMPLATE_LANGUAGE_AM` | no | Language code of approved Amharic versions; Amharic owners get English without it. |
| `WHATSAPP_APP_SECRET` | for the webhook | Verifies `X-Hub-Signature-256`. |
| `WHATSAPP_VERIFY_TOKEN` | for the webhook | 16+ chars, also entered in Meta. |
| `WHATSAPP_GRAPH_API_VERSION` | no | Default `v27.0`; confirm the current version in your Meta app. |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | no | For your records. |

Nothing is `NEXT_PUBLIC_`; no secret reaches the browser. **Admin → Meetings → Setup** shows which are configured (never
their values) and which profiles' owners can't be reached.

## Admin

- `/admin/meetings`: Needs help · Awaiting owner · Awaiting member · Confirmed · All, filters by member email, profile id
  and date; **Setup** tab with the configuration checklist and unreachable owners.
- `/admin/meetings/[id]`: details, per-channel notification status (attempts, masked destination, sanitized error,
  **Retry**), **Resend invitations**, **Create manual link**, **Revoke response links**, **Cancel request** (reason,
  staff-only), **Completed / No-show**, full history.
- `/admin/profiles/[id]#meetings`: availability (zone, weekly windows, blocked dates, length, buffer, notice, window,
  types, on/off) and owner notifications (language, WhatsApp number + opt-in/opt-out, Telegram setup link / unlink).
- `/admin/settings`: **Meeting response links expire after (hours)**.

## Tests

`convex/meetings.test.ts`, `convex/meetingOwner.test.ts`, `convex/meetingNotify.test.ts`, `convex/meetingAdmin.test.ts`,
`convex/lib/meetings/meetings-lib.test.ts` (state machine, DST, slots). Run with `npm test`.

## Known limitations

- The Telegram Mini App has no meeting screens yet; Mini App users request meetings on the website.
- Owners can't cancel a confirmed meeting themselves; they contact support and an admin cancels it.
- Amharic strings (bot, owner page) were machine-written and need review by a native speaker.
- Vercel's own edge request logs record request paths, which include the token; keep log retention short. The token is
  single-decision and expires.
