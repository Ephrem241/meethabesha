# Habesha Hookup

A mobile-first, subscription-based profile discovery and contact marketplace for the Ethiopian market.
Administrators publish consent-verified profiles; customers browse for free and subscribe to unlock contact details.

**Stack:** Next.js 15 (App Router) · TypeScript · Tailwind CSS v4 · Convex (database, functions, file storage, crons) ·
Convex Auth (email + password) · Chapa payments (plus an explicit test mode) · Resend email · Zod + React Hook Form ·
Radix primitives · Framer Motion · Lucide icons · Vitest + convex-test.

The brand name is configurable (`NEXT_PUBLIC_SITE_NAME` / `SITE_NAME`), defaulting to "Habesha Hookup".

---

## Architecture

```
app/                    Next.js routes
  (site)/               Public + customer pages (header, footer, mobile bottom nav)
    page.tsx            Home
    discover/           Grid + swipe discovery, search, filters, infinite scroll
    profiles/[id]/      Profile detail, unlock flow, report/block
    plans/ checkout/    Plans, provider return page, test-mode checkout simulator
    (auth)/             login, register, forgot-password
    account/            overview, subscription, unlocked, favorites, settings
    safety/ privacy/ terms/ removal-request/
  admin/                Staff dashboard (role-filtered navigation)
components/             UI primitives, site chrome, profile/plan components, admin widgets
convex/                 Backend
  schema.ts             Data model
  lib/                  permissions (RBAC), billing, payment providers, dates, audit, rate limit…
  profiles.ts           Public discovery queries (never touch private contacts)
  adminProfiles.ts      Staff-only profile CRUD, photos, consent, verification, publishing
  unlocks.ts            Atomic contact unlock + contact access
  payments.ts           Checkout, verification, idempotent activation, refunds, cleanup
  paymentsHttp.ts       Chapa webhook / callback (HTTP actions)
  plans.ts subscriptions.ts favorites.ts reports.ts admin.ts settings.ts users.ts
  crons.ts              Subscription expiry, abandoned-checkout cleanup
  seed.ts               Clearly-flagged demo data (dev/QA only)
  *.test.ts             Business-rule tests
```

### Key design decisions

- **Privacy boundary.** `profiles` holds only public-safe fields. Phone/WhatsApp numbers and consent records live in
  `privateContacts`, which no public query reads. Every customer-facing profile goes through the whitelist projection
  `toPublicProfile` (age is computed — the date of birth is never returned). Page metadata uses only name, age and city.
- **Only staff manage profiles.** Every staff mutation calls `requirePermission(...)` on the server.
  Roles: `super_admin` (everything, plans/prices, payments, settings, staff), `admin` (profiles, contacts, customers,
  subscriptions, credits), `moderator` (review profiles, verification, consent, reports — no phone numbers).
- **Consent before publication.** Publishing requires an 18+ subject, consent `granted` with a documented source and date,
  and photo consent if photos exist. Revoking consent auto-hides the profile and stops serving its contact, including to
  customers who unlocked it earlier.
- **Payments are verified server-side.** A redirect, callback or webhook only tells the backend *which* reference to
  check; `verifyAndApply` asks the provider's API, `applyVerification` checks amount + currency and activates the
  subscription inside a single transaction guarded by `processedAt` (idempotent under replays and races).
  Plan terms are snapshotted at checkout, so later price edits never change what was paid for.
- **Atomic unlocks.** `unlocks.unlock` is one serializable Convex mutation: duplicate check → consent check →
  subscription check → credit check → decrement → insert. Concurrent requests are retried by Convex's OCC and the loser
  sees the existing unlock, so no double deduction.
- **Billing-cycle policy.** Every successful payment (new, renewal or plan change) starts a fresh period from now with the
  plan's allowance; the previous active subscription is marked `replaced`. Unused credits do not roll over unless the
  `creditsRollover` setting is on. Plans don't auto-charge (Chapa has no card-on-file recurring billing); customers renew
  by purchasing again. Cancellation is immediate (cancelled subscriptions cannot authorize unlocks).
- **Prices are data.** Plans (price, currency, interval, allowance, perks, popular flag, order, active flag) live in the
  `plans` table and are edited in `/admin/plans`. Nothing in the UI hardcodes prices.

---

## Local development

Prerequisites: Node 20+ and a free [Convex](https://convex.dev) account.

```bash
npm install
npx convex dev            # first run: log in, create a project; writes NEXT_PUBLIC_CONVEX_URL to .env.local
npx @convex-dev/auth      # generates JWT_PRIVATE_KEY + JWKS and sets SITE_URL on the deployment
npx convex env set SITE_URL http://localhost:3000

# Payments for local testing (simulated, no money moves):
npx convex env set PAYMENT_PROVIDER test
npx convex env set ALLOW_TEST_PAYMENTS true

npm run dev               # runs Next.js and Convex together
```

Then:

1. Seed the starting plans (editable afterwards): `npx convex run plans:seedDefaults`
2. Register an account at `/register`, then make it super admin:
   `npx convex run users:grantRole '{"email":"you@example.com","role":"super_admin"}'`
   (internal function — only callable with your deploy credentials).
3. Optional demo data (fictional, flagged `isDemo`, shows a "Demo" badge):
   `npx convex run seed:demoProfiles '{"adminEmail":"you@example.com"}'` — remove with `npx convex run seed:removeDemoData`.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Next.js + Convex dev servers |
| `npm test` | Backend business-rule tests (convex-test, in-memory) |
| `npm run typecheck` | Type-check frontend and `convex/` |
| `npm run build` | Production build (includes lint) |
| `node scripts/offline-codegen.cjs` | Regenerates `convex/_generated` without a deployment (CI/sandbox fallback; `npx convex dev` does this normally) |

---

## Environment variables

See [`.env.example`](.env.example).

| Where | Variable | Required | Purpose |
| --- | --- | --- | --- |
| Next.js | `NEXT_PUBLIC_CONVEX_URL` | yes | Convex deployment URL |
| Next.js | `NEXT_PUBLIC_SITE_URL` | yes (prod) | Canonical URL for metadata, sitemap |
| Next.js | `NEXT_PUBLIC_SITE_NAME` | no | Brand name (default "Habesha Hookup") |
| Convex | `SITE_URL` | yes | Frontend URL (payment return URL, auth) |
| Convex | `JWT_PRIVATE_KEY`, `JWKS` | yes | Convex Auth signing keys |
| Convex | `PAYMENT_PROVIDER` | yes to sell | `chapa` or `test` |
| Convex | `CHAPA_SECRET_KEY` | for Chapa | Chapa secret key |
| Convex | `CHAPA_WEBHOOK_SECRET` | recommended | Verifies webhook HMAC signatures |
| Convex | `ALLOW_TEST_PAYMENTS` | test mode only | Must be `true` for test mode; never set in production |
| Convex | `RESEND_API_KEY`, `EMAIL_FROM` | for email | Password reset codes, payment confirmations |
| Convex | `SITE_NAME` | no | Brand name in emails/checkout |

If no payment mode is configured, the plans page shows that payments are unavailable and checkout is refused.

---

## Deployment

1. **Convex:** `npx convex deploy` (production deployment). Set every Convex variable above on the production deployment
   with `npx convex env set --prod ...` (run `npx @convex-dev/auth --prod` for the auth keys). Do **not** set
   `ALLOW_TEST_PAYMENTS` in production.
2. **Frontend (e.g. Vercel):** build command `npx convex deploy --cmd 'npm run build'` with `CONVEX_DEPLOY_KEY` set, plus
   `NEXT_PUBLIC_SITE_URL` and optionally `NEXT_PUBLIC_SITE_NAME`.
3. **Chapa dashboard:** set the webhook URL to `https://<your-deployment>.convex.site/payments/chapa/webhook` and the same
   secret as `CHAPA_WEBHOOK_SECRET`. The callback URL (`/payments/chapa/callback`) is sent automatically per transaction.
4. Seed plans, grant the first super admin (see above), adjust prices in `/admin/plans`, and configure settings in
   `/admin/settings` (the integrations panel shows what's configured).

---

## Testing

`npm test` runs 38 tests against the real Convex functions in an in-memory backend:

- **Unlocks:** sign-in required; subscription required; exactly one credit per unique profile; re-opening is free;
  three concurrent unlocks deduct one credit; out-of-credits; unpublished profiles; missing/pending/revoked consent;
  consent revocation hides previously unlocked contacts; expired, cancelled and suspended accounts.
- **Payments:** verified payment activates the plan with its credits; a redirect without payment activates nothing;
  failed payments; replayed and concurrent verifications are idempotent; amount/currency mismatch rejected; customers
  can't verify or simulate others' payments; price edits don't affect started checkouts; renewal resets credits;
  rollover setting; payments disabled; inactive plans; late success after abandonment; refunds cancel the subscription.
- **Security:** customers and anonymous callers are refused by every admin function; moderators can't see phone numbers
  or edit/publish; admins can't manage plans or staff; minors can't be created or shown; publishing requires documented
  consent; deletion requires archiving; public queries never contain contact, consent or date-of-birth fields; audit logs
  never contain phone numbers; advanced filters are plan-gated server-side.

---

## Status

### Completed
- Customer site: home, discovery (grid + swipe, search, city/age/gender/verified filters, plan-gated advanced filters,
  infinite scroll), profile detail with photo gallery, favorites, report/block, plans, checkout + return, auth,
  password reset, account area (subscription dashboard, payment history, unlock history, favorites, settings, account closure).
- Admin: dashboard with real metrics and 30-day charts, profiles (create, edit, multi-photo upload/reorder/delete, main
  photo, verification, consent, contact details, publish/hide/archive/feature, history, retention-aware deletion),
  plans, subscriptions, payments (re-verify, refund status), credits (support adjustments), unlocks, customers
  (suspend/reactivate), moderation queue (reports + removal requests), settings + staff roles, audit logs.
- Security: server-enforced RBAC, private contact separation, consent workflow, rate limiting (checkout, reports,
  removal requests), audit logging without PII/secrets, security headers, no secrets in frontend code.
- SEO: metadata, Open Graph, sitemap, robots, FAQ structured data. Mobile-first layouts checked for horizontal overflow at
  360, 390, 768 and 1440 px.

### External setup required / known limitations
- **Chapa has not been tested against the live API** from this environment (no merchant credentials or network access
  to Chapa). The integration follows Chapa's documented initialize/verify endpoints; run a sandbox payment with
  your test keys before launch. Test mode is clearly labelled and refuses to run unless `ALLOW_TEST_PAYMENTS=true`.
- **End-to-end browser flows were run against the live dev deployment** (test payment mode): anonymous browse →
  sign-in prompt, register, "subscription required" prompt, test checkout → plan activated with credits, unlock
  reveals contact and decrements credits, account subscription/unlocked pages, and every `/admin` page with live data.
  Repeat the payment step with real Chapa sandbox keys, and on the production deployment, before launch.
- Email requires a Resend account and verified sending domain.
- Dashboard metrics scan tables — fine at launch scale; switch to `@convex-dev/aggregate` counters as data grows.
- Privacy policy and terms are templates and need legal review for Ethiopian law.
- Recurring auto-billing isn't implemented (renewal is a manual repurchase), since Chapa checkout is one-off.
