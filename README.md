# Habesha Hookup

A mobile-first, subscription-based profile discovery app for the Ethiopian market. Admins publish consent-verified
profiles; customers browse for free and subscribe to unlock contact details.

**Stack:** Next.js 15 · TypeScript · Tailwind CSS v4 · Convex (database, auth, storage, crons) · manual bank/Telebirr
payments with admin approval · Resend email · Vitest

## Payments

Customers pick a plan, transfer the amount to one of the payment accounts shown at checkout, and upload a receipt
screenshot with the transaction ID. An admin or super admin reviews it in `/admin/payments` and approves (the plan
activates immediately) or rejects it with a reason the customer sees. A transaction ID can't be reused on another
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
| Convex | `RESEND_API_KEY`, `EMAIL_FROM` | Email sending (payment confirmations; new-receipt alerts go to the support email set in `/admin/settings`) |
| Convex | `SITE_NAME` | Brand name in emails (optional) |

## Deployment

1. Deploy the backend with `npx convex deploy` and set the Convex variables with `npx convex env set --prod ...`.
2. Deploy the frontend (e.g. Vercel) with build command `npx convex deploy --cmd 'npm run build'` and
   `CONVEX_DEPLOY_KEY` set.
3. Seed plans, create the first super admin, set prices in `/admin/plans`, and add payment accounts in
   `/admin/settings`.
