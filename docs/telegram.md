# Telegram bot, Mini App and AI matchmaker

The bot, the Mini App (`/tg`) and the AI matchmaker are three more ways into the same product. They use the website's
accounts, memberships, contact credits, access rules, reports and admin roles. Nothing is duplicated, so switching
platform can't bypass a limit.

## Architecture

```
Telegram ── POST https://<deployment>.convex.site/telegram/webhook   (secret-token header)
   │          ├─ pre_checkout_query → validated now, answered synchronously
   │          └─ everything else    → dedupe(update_id) → per-user rate limit → scheduled processUpdate
   │                                     └─ internal functions → shared cores → Bot API
Mini App https://<site>/tg ── Convex Auth "telegram" credentials provider (initData HMAC checked on the server)
   │                          → a normal session → the same public queries and mutations as the website
Website /dashboard/settings ── pairing code → bot claims it → signed-in user confirms → link
AI matchmaker ── ai.sendMessage / respondInternal → moderation → Claude tool loop → restricted tools → redaction
```

Shared cores (one implementation each, used by every platform):

| Core | File | Used by |
| --- | --- | --- |
| Contact unlock (credits, tiers, consent, idempotent reopen) | `convex/lib/unlock.ts` | website and Mini App (`unlocks.unlock`), bot |
| Discovery (access, filters, advanced-filter perk) and ranking | `convex/lib/discovery.ts` | website, Mini App, bot, AI tools |
| Favorites, blocks, reports | `convex/lib/social.ts` | website, Mini App, bot |
| Starting a payment and activating it | `convex/payments.ts` `startPayment`, `convex/lib/billing.ts` | manual checkout, Telegram Stars |

The platform of each unlock and report (`web`, `telegram_bot`, `telegram_miniapp`) is decided on the server. Mini App
sessions are recorded in `telegramSessions`. It is stored for audit and analytics only.

## Accounts and linking

- There are no Telegram-only accounts. A Telegram account links to a website account (email + password, 21+ confirmed).
  The Mini App can sign in or register with the existing password provider.
- A Telegram account is identified by its numeric id, taken from the authenticated webhook or from initData verified
  on the server. The username is only shown, never used to find or sign in anyone.
- **Linking from the website** takes two authenticated steps, so a leaked code alone links nothing:
  1. `telegram.linking.createLinkToken` creates a single-use code (32 random bytes, valid 10 minutes). Only its
     SHA-256 hash is stored, and creating a code cancels the previous one.
  2. The bot receives `/start link_<code>` and `claimLinkToken` binds the code to that Telegram id. If a second
     Telegram id claims the same code, the code is cancelled and the conflict is audit-logged.
  3. The signed-in website user confirms the Telegram name and username shown (`confirmLink`).
- **Linking from the Mini App:** the user signs in with a password inside the Mini App, then `linkFromMiniApp`
  verifies initData (at most 1 hour old).
- Links are unique both ways, and this is enforced inside one transaction. Every link is audit-logged, confirmed in
  Telegram, and emailed to the account owner.
- **Mini App sign-in:** the `telegram` credentials provider (`convex/auth.ts` → `telegram/auth.ts`).
  - initData must have a valid HMAC for our bot and be at most 24 hours old.
  - The account must be linked, active and 21+ confirmed.
  - The session is created by our code, lasts 7 days, and is tracked so it can be revoked.
- **Unlinking** (website, bot, Mini App or admin) deletes the link, every Telegram session and refresh token, the chat
  state and any unused codes. `authUserId` (`convex/lib/permissions.ts`) rejects a token whose session was deleted, so
  revocation takes effect at once.
- **Closing an account** also removes the Telegram link, sessions, AI conversations and saved preferences.
- **Mini App start-up check:** `miniAppIdentity` confirms the signed-in session belongs to the Telegram user who opened
  the app. Otherwise the Mini App signs out.

## Bot

`convex/telegram/bot.ts` holds routing, `botData.ts` data access and `views.ts` rendering (plain text, never
`parse_mode`, so profile text can't inject formatting).

| Command | Behaviour |
| --- | --- |
| `/start` | Welcome in English or Amharic with the bottom keyboard (below), then the plan list. Handles `link_<code>` (account linking) and `mo_<code>` (profile-owner meeting notifications, see [meetings.md](meetings.md)). |
| `/plans` | Every active plan with price, unlocks and features, and a button per plan (plan → payment method → receipt). |
| `/samples` | The homepage's free sample profiles: one face-blurred photo album (`sendMediaGroup`, protected), then a list with a View button per profile and "See plans". |
| `/how` | How it works in 4 steps, then short FAQ answers and a link to the website FAQ. |
| `/stopmeetings` | Profile owners: stop meeting-request notifications in this chat. |
| `/discover` | One card at a time with a face-blurred photo, ◀ ▶, save, unlock, report, block, filters (city, age, intention*). Unlinked users see the free samples only. |
| `/ai` | Matchmaker mode until `/stop` or another command. |
| `/membership` | Current plan and credits. Pay with Stars (`sendInvoice`) or by bank / Telebirr on the website. |
| `/unlocks` | Unlock history. "Show contact" reopens for free while the membership covers the profile. |
| `/report` | Pick a recently viewed profile, a reason and an optional note. |
| `/settings`, `/help`, `/language`, `/stop` | Language, notifications, unlink, account deletion (in the Mini App), help and safety tips. |

\* Intention is an advanced filter, as on the website (VVIP and Super VVIP).

**Bottom keyboard.** `/start` sends a persistent reply keyboard: **💎 Plans**, **🔥 Sample Profiles**, **ℹ️ How it works**
and **☰ Menu**. The last one opens the inline menu with Discover, AI assistant, membership, unlocks, settings and help.
A tap sends the label as text, and `replyAction` in `views.ts` matches it in both languages before any chat mode, so a
tap in AI or receipt mode never goes to the AI or gets read as a transaction ID. Typed words ("plans") work in the menu.
Changing the language re-sends the keyboard.

- Profile and contact messages use `protect_content` (no forwarding or saving).
- Callback data is a compact code of at most 64 bytes. It is untrusted, and every handler re-checks access.
- Updates are deduplicated by `update_id`.
- Users are limited to 30 updates a minute, and payments are never dropped.
- Group chats and other bots are ignored.

## Telegram Stars

`convex/telegramPayments.ts`. Telegram requires Stars for digital goods sold inside bots and Mini Apps. Website
customers still pay by manual bank / Telebirr transfer.

1. `prepareForBot` / `prepareForMiniApp` create a pending payment with `provider: "telegram_stars"` and
   `currency: "XTR"`. The plan's terms are snapshotted exactly as for manual checkout.
2. The invoice payload is our payment reference. The Mini App opens the invoice with `Telegram.WebApp.openInvoice`;
   the bot sends it with `sendInvoice`.
3. Pre-checkout is approved only if all of these hold: the reference, the payer's Telegram id, the amount and currency,
   the plan still active, and the user active.
4. `successful_payment` triggers `processSuccessfulPayment`.
   - It is idempotent: each Telegram charge id is processed once, and each payment activates once (`processedAt`).
   - It activates through the same `activateSubscriptionForPayment` as manual payments, so the billing-cycle rules are
     unchanged.
   - An amount mismatch or a second charge is marked `refund_pending` and refunded automatically with
     `refundStarPayment`.
5. Staff with `payments.manage` refund successful Stars payments in `/admin/payments`. Refunding cancels the membership
   the payment activated.

## AI matchmaker

`convex/ai/`. Claude via `@anthropic-ai/sdk`. The default is `claude-opus-5-5` at `low` effort, with the server-side
refusal fallback on. The model, effort, daily limit and extra guidance are changed from the command line (see
[Changing bot and AI settings](#changing-bot-and-ai-settings)).

1. **Kill switch and limits:** a kill switch, the 21+ check, 6 messages a minute, a daily limit set by admins, and
   1,000 characters per message.
2. **Pre-moderation** (`moderation.ts`, English and Amharic) declines any of the following, logs them in
   `aiSafetyEvents` for moderators, and never sends them to the model:
   - minors
   - explicit or transactional sexual requests
   - locating, tracking or unblurring people
   - violence and abuse

   Requests for contact details get an explanation of how unlocking works.
3. **Tools** (`data.ts`):
   - `search_profiles`, `get_profile`, `get_my_membership`, `save_preferences` and `present_profiles`.
   - They run as the member, with the member's real access: free samples, tier categories, blocks, the
     advanced-filter perk.
   - They return only public fields. They never read `privateContacts` or payments.
4. **No invented profiles:** `present_profiles` accepts only profile ids that a tool returned in this conversation.
   Cards are re-checked against live access before they are shown.
5. **Output redaction:** phone numbers and emails are removed from replies.
6. **Transcript:** stored append-only and replayed unchanged (the API checks earlier history). The system prompt is
   frozen for each conversation, and conversations rotate after 30 messages or about 200 KB, or when the model
   changes. They are deleted after 30 days.

## Database changes

All changes are additive, so existing documents stay valid.

New tables:

| Table | Purpose |
| --- | --- |
| `telegramAccounts` | Website ↔ Telegram links |
| `telegramLinkTokens` | Hashed pairing codes |
| `telegramSessions` | Revocable Mini App sessions |
| `telegramUpdates` | Webhook dedupe |
| `telegramChatState` | Bot position, mode and language |
| `telegramDailyStats`, `telegramDailyActive` | Analytics (no message content) |
| `aiConversations` | Transcripts and display history |
| `aiSafetyEvents` | Declined requests, redacted excerpt |
| `discoveryPreferences` | Ranking only, never access |

New optional fields:

- `plans.starsPrice`
- `payments.telegramUserId`, `payments.telegramChargeId` (index `by_telegram_charge`)
- `contactUnlocks.source`
- `reports.source`

Bot and AI settings are stored as rows `telegram.bot` and `ai.config` in `settings`.

New permissions:

| Permission | Roles | Allows |
| --- | --- | --- |
| `telegram.read` | admin, super_admin | Telegram analytics and linked accounts |
| `telegram.manage` | admin, super_admin | Unlinking an account |
| `bot.manage` | super_admin | Webhook status check (settings themselves are changed from the command line) |
| `ai.manage` | super_admin | AI configuration API (no dashboard screen; command line instead) |

The AI safety queue uses the existing `reports.manage`.

## Endpoints

- HTTP: `POST {CONVEX_SITE_URL}/telegram/webhook`.
- Public Convex functions:
  - `telegram.linking.*`: `publicConfig`, `myLink`, `createLinkToken`, `confirmLink`, `cancelLink`,
    `linkFromMiniApp`, `miniAppIdentity`, `unlink`, `updateTelegramSettings`
  - `users.confirmAdult`
  - `profiles.recommended`
  - `reports.myBlocks`
  - `ai.assistant.sendMessage`
  - `ai.data.*`: `history`, `resetConversation`, `myPreferences`, `updatePreferences`
  - `telegramPayments.createStarsInvoice`, `telegramPayments.refundStars` (staff)
- Admin Convex functions: `telegram.admin.*`
  - `stats`, `accounts`, `unlinkAccount`
  - `botSettings`, `updateBotSettings`
  - `aiConfig`, `updateAiConfig`
  - `safetyEvents`, `resolveSafetyEvent`
  - `setup`, `webhookInfo`
- Auth provider: `signIn("telegram", { initData })`.

Everything else is internal.

## Telegram setup

1. In **@BotFather**:
   - `/newbot`, then note the token and username.
   - `/mybots` → your bot → **Bot Settings** → **Configure Mini App** → enable it with URL `https://<your-site>/tg`.
   - **Payments**: Telegram Stars need no payment provider for digital goods.
   - Optional: set the description, about text and profile photo in the bot settings.
2. Set the Convex variables:
   ```bash
   npx convex env set --prod TELEGRAM_BOT_TOKEN "123456789:AA..."
   npx convex env set --prod TELEGRAM_BOT_USERNAME "your_bot"
   npx convex env set --prod TELEGRAM_WEBHOOK_SECRET "$(openssl rand -hex 32)"
   npx convex env set --prod ANTHROPIC_API_KEY "sk-ant-..."
   npx convex env set --prod SITE_URL "https://<your-site>"   # must be public https for Mini App buttons
   ```
3. Register the webhook: in `/admin/telegram` → **Overview** press **Register webhook** (super admin), or run
   `npx convex run --prod telegram/admin:cliRegisterWebhook`. This calls `setWebhook` with the secret token,
   `setMyCommands` (English and Amharic) and `setChatMenuButton`. **Until this is done the bot doesn't answer `/start`.**
   **Check** shows the registered URL and warns when it isn't this deployment's `CONVEX_SITE_URL/telegram/webhook`.
4. Set a Stars price on each plan in `/admin/plans`. A plan without one isn't sold with Stars.
5. Review the AI matchmaker settings if needed (see below), then test end to end.

## Changing bot and AI settings

The dashboard no longer has Bot settings or AI matchmaker screens; the bot and matchmaker keep their saved settings.
To change them, run these internal functions from the project folder (omitted fields keep their current value; each
change is audit-logged as a command-line change):

```bash
# Bot: maintenance mode, profile photos in chat, Mini App buttons, extra welcome lines
npx convex run --prod telegram/admin:cliSetBotSettings '{"maintenance":true}'
npx convex run --prod telegram/admin:cliSetBotSettings '{"welcomeEn":"Welcome!","welcomeAm":"እንኳን ደህና መጡ!"}'

# AI matchmaker: on/off, model, effort, daily limit per member, extra guidance
npx convex run --prod telegram/admin:cliSetAiConfig '{"enabled":false}'
npx convex run --prod telegram/admin:cliSetAiConfig '{"model":"claude-sonnet-5-5","dailyLimit":40}'

# Re-register the webhook, commands and Mini App button (after a deploy or a new bot token)
npx convex run --prod telegram/admin:cliRegisterWebhook
```

## Environment variables

| Where | Variable | Required | Purpose |
| --- | --- | --- | --- |
| Convex | `TELEGRAM_BOT_TOKEN` | for Telegram | Bot API token. It is never logged. |
| Convex | `TELEGRAM_BOT_USERNAME` | for Telegram | Deep links (`t.me/<bot>?start=…`) |
| Convex | `TELEGRAM_WEBHOOK_SECRET` | for Telegram | Webhook authentication, 16–256 characters from `[A-Za-z0-9_-]` |
| Convex | `ANTHROPIC_API_KEY` | for AI | Claude API |
| Convex | `SITE_URL` | yes | Mini App URL (`SITE_URL/tg`), website links in the bot |
| Convex | `SITE_NAME` | no | Brand name in bot messages and invoices |
| Convex | `CONVEX_SITE_URL` | automatic | Webhook URL |
| Convex | existing `JWT_PRIVATE_KEY`, `JWKS`, `IMAGE_SIGNING_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM` | as before | Auth, signed photos, link alert emails |

There are no new `NEXT_PUBLIC_*` variables: the website reads the bot username from `telegram.linking.publicConfig`.

## Deployment checklist

**Before deploying**
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` all pass.
- [ ] The Convex variables above are set on the production deployment (`npx convex env list --prod`).
- [ ] `SITE_URL` is the public https site URL. Telegram rejects http and localhost for Mini App buttons.

**Convex**
- [ ] `npx convex deploy` (Vercel runs `npx convex deploy --cmd 'npm run build'` with `CONVEX_DEPLOY_KEY`, unchanged).
- [ ] The schema push succeeds. All new fields and tables are optional or new, so no migration is needed.
- [ ] The crons are listed in the Convex dashboard: `telegram cleanup` (hourly) next to the existing ones.

**Vercel**
- [ ] Deploy as before. `next.config.ts` lets only `/tg` be framed, and only by `web.telegram.org`; every other page
      still sends `X-Frame-Options: DENY`.
- [ ] Open `https://<site>/tg` in a browser. It should ask you to open it from the bot, or show a "browser preview"
      banner if you're signed in.

**Telegram**
- [ ] In @BotFather, the Mini App URL is `https://<site>/tg`.
- [ ] **Register webhook** in `/admin/telegram` (or `npx convex run --prod telegram/admin:cliRegisterWebhook`) succeeds
      for every step.
- [ ] Overview → Check webhook shows the registered URL with no recent error.

**Smoke test (production or staging)**
- [ ] `/start` in the bot shows the welcome in your Telegram language with the bottom keyboard, then the plans. Switch
      the language with `/language`.
- [ ] **🔥 Sample Profiles** shows the blurred album and the list; **💎 Plans** leads to payment; **ℹ️ How it works**
      shows the steps and FAQ.
- [ ] On the website: Dashboard → Settings → Connect Telegram → open the bot → confirm on the website, and the bot
      says "linked".
- [ ] `/discover` shows only what the account's membership allows. Unlock in the bot, and the website shows one credit
      used.
- [ ] Open the Mini App from the menu button. It signs in automatically, and Discover, profile and unlock work.
- [ ] Buy a plan with Stars (use a low test price) and check that the membership is active on the website. Refund it in
      `/admin/payments` and check that the membership is cancelled.
- [ ] `/ai`: ask in English and in Amharic. A request mentioning someone under 21 is declined and shows in
      `/admin/telegram` → AI safety.
- [ ] Unlink from the website. The Mini App signs out the next time it loads data.

**Rollback:** turn on maintenance mode or switch the Mini App off in `/admin/telegram` → Bot settings, and switch the AI
off under AI matchmaker. To stop the bot completely, call `deleteWebhook` or unset `TELEGRAM_BOT_TOKEN`. The website is
unaffected.

## Tests

`npm test` runs the following against convex-test, with Telegram and Anthropic `fetch` stubbed:

| File | Covers |
| --- | --- |
| `convex/lib/telegram/initData.test.ts` | Signature, tampering, wrong bot, expiry, duplicate keys, callback codec |
| `convex/telegram/linking.test.ts` | Pairing codes, takeover attempts, duplicates, 21+, Mini App linking and sign-in, username never used, unlink revocation, identity check, account closure |
| `convex/telegram/webhook.test.ts` | Secret token, fail-closed, dedupe, size limits, rate limits, synchronous pre-checkout answers |
| `convex/telegram/bot.test.ts` | Commands, samples for unlinked users, confirmed unlocks with protected content, forged callbacks, maintenance mode, Stars payment in chat |
| `convex/telegramPayments.test.ts` | 3/10/30 allowances, duplicate charges, mismatches, pre-checkout rules, renewals, shared records with manual payments, refunds and their permissions, expiry |
| `convex/crossPlatform.test.ts` | One set of credits across website, bot and Mini App; tier rules; contact privacy; Telegram never writes profiles |
| `convex/ai/assistant.test.ts`, `convex/ai/moderation.test.ts` | No invented or out-of-tier profiles, no contact data sent to the model, moderation in English and Amharic, refusals, append-only transcript, limits |
| `convex/telegram/admin.test.ts` | Permission matrix, webhook setup |
| `convex/lib/i18n/i18n.test.ts` | English and Amharic key and placeholder parity |

## Known limitations

- The Amharic strings are machine-authored. Have a native speaker review `convex/lib/i18n/am.ts` before launch.
- Members' age assurance is self-declaration at sign-up (as on the website). Profile subjects keep the existing staff
  ID check.
- Photos the bot sends are face-blurred and protected, but Telegram keeps its own copy, which can't be recalled if a
  profile is later unpublished. Turn off "Send profile photos" for text-only cards.
- Live Telegram, Stars and Anthropic calls can't run in CI. They are covered with stubbed `fetch`, so do the smoke test
  above on a real bot. The Convex bundle (including `@anthropic-ai/sdk` in the default runtime) is checked by
  `npx convex deploy`, not by `npm run build`.
- AI moderation is rules plus the model's own judgement, not a dedicated classifier. Expect some false positives and
  negatives, and review the AI safety queue.
- "For you" match reasons are generated in English.
- Admin analytics scan small tables. At scale, move the counters to `@convex-dev/aggregate`.
