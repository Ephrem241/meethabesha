# Meethabesha

A mobile-first, subscription-based premium profile directory for the Ethiopian market. Admins publish consent-verified,
age-verified profiles. Visitors preview four free samples with faces blurred, and members buy a VIP, VVIP or Super VVIP
membership to see full photos and unlock contact details.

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
- Up to 4 admin-selected profiles are free samples. Anyone can preview them with faces blurred.
- Each unique profile costs one unlock, once per user. Repeat requests are free and never double-charge. Unlocks
  record the member's tier and the profile's category.
- Contact details and full photos are shown only while the member's current membership covers the profile. Expired or
  downgraded members keep their unlock history, and get the details back (without spending another unlock) when they
  re-subscribe.
- Super admins edit prices, durations and allowances in `/admin/plans` (one plan per tier).

## Protected images

Each photo has a private original and a face-blurred public preview, both made in the admin's browser when the photo is
uploaded. Customers never receive raw storage URLs. Every photo is served by `GET <CONVEX_SITE_URL>/img?t=<token>`
([`convex/images.ts`](convex/images.ts)):

- **Preview tokens** are stable, so server rendering and link previews work. They stop working once the profile is
  unpublished or photo consent is withdrawn.
- **Original tokens** are bound to one member and expire after 10–15 minutes.
- **Staff tokens** work the same way for admins.

Every request is re-authorized against the live database, so revoking access (expiry, downgrade, unpublishing, consent
withdrawal) takes effect immediately.

## Payments

Customers pick a plan, transfer the amount to one of the payment accounts shown at checkout, and upload a receipt
screenshot with the transaction ID. An admin or super admin reviews it in `/admin/payments` and approves (the plan
activates immediately) or rejects it with a reason the customer sees. Approval runs in a single transaction guarded by
`processedAt`, so a payment can never activate a membership twice. Nothing the customer submits activates anything on
its own. Renewing the same tier early extends from the current end date. A transaction ID can't be reused on another
payment. Super admins manage the payment accounts in `/admin/settings`; plans can't be bought until one is active.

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
| Convex | `SITE_NAME` | Brand name in emails (optional) |

## Deployment

1. Deploy the backend with `npx convex deploy` and set the Convex variables with `npx convex env set --prod ...`.
2. Deploy the frontend (e.g. Vercel) with build command `npx convex deploy --cmd 'npm run build'` and
   `CONVEX_DEPLOY_KEY` set.
3. Seed plans, create the first super admin, set prices in `/admin/plans`, and add payment accounts in
   `/admin/settings`.
4. After upgrading an existing deployment, backfill the membership tier fields (safe to re-run):
   `npx convex run --prod migrations:backfillMembershipTiers`. Then check that every plan in `/admin/plans` shows a tier,
   and verify the age of each published profile on its admin page.
