# Hosting on Cloudflare

The site can run on Cloudflare Workers instead of Vercel. It needs the **Workers Paid** plan (from $5/month): the free
plan allows 10 ms of CPU per request, and one password check needs about 100 ms.

| Part | What it is |
| --- | --- |
| `meethabesha` ([`wrangler.jsonc`](../wrangler.jsonc)) | The website, built with OpenNext, run near the database (Dublin). Its cron trigger runs `/api/cron` every minute. |
| `meethabesha-blur` ([`cloudflare/blur/`](../cloudflare/blur/)) | Private Worker with a container that runs the face-blur engine (`convex/imaging/engine.ts`). It starts on demand, sleeps after a minute, has no public URL and no internet access. |
| `meethabesha-next-cache` | R2 bucket for cached pages. Separate from the photo bucket. |

Differences from Vercel:

- Photos load straight from R2 without resizing. Signed photo URLs change, so paid resizing would bill each new URL.
- New photos are blurred by the next cron run, so within about a minute plus processing time.
- Each request opens its own database connections (`lib/server/runtime/sql.ts`); Workers can't share them.

## First deployment

1. Turn on Workers Paid in the Cloudflare dashboard.
2. Create the cache bucket: `npx wrangler r2 bucket create meethabesha-next-cache`.
3. In GitHub (Settings → Secrets and variables → Actions) add the secrets `CLOUDFLARE_API_TOKEN`,
   `CLOUDFLARE_ACCOUNT_ID` and `DATABASE_URL`. The token needs edit rights for Workers Scripts, Containers and R2.
4. Run the workflow **Deploy to Cloudflare**. Don't deploy from a computer that has `.env.local`: the build would copy
   its values into the Worker.
5. Set the Worker's variables from the table in the [README](../README.md#environment-variables) with
   `npx wrangler secret put <NAME>`. Until then, pages that need the database fail.
6. Test on the `workers.dev` address. It uses the live database. Sign in, open photos, upload one in the admin and check
   that it is blurred.

## Moving the domain

1. Add `meethabesha.com` to Cloudflare and compare the imported DNS records with Namecheap **before** changing
   nameservers. Email needs the `MX` record on `@`, the `send` CNAME, and the `resend._domainkey` and `_dmarc` TXT
   records, all "DNS only".
2. Change the nameservers at Namecheap and wait until Cloudflare shows the zone as active.
3. Delete the `@` and `www` records that point to Vercel and add `www.meethabesha.com` as a custom domain of the
   `meethabesha` Worker. Redirect `meethabesha.com` to it with a redirect rule.
4. Supabase's `run-scheduled-jobs` cron calls the same address. Jobs are claimed, so both schedulers can run together, but
   it is no longer needed: `select cron.unschedule('run-scheduled-jobs');`. If you keep it, its Vault secret must equal
   the Worker's `CRON_SECRET`.
5. Set the GitHub repository variable `CLOUDFLARE_DEPLOY` to `on`, so pushes to the default branch (`ccr-8e52bf2b-sbwvl5`) deploy, and disconnect Vercel.

## Commands

`npm run cf:deploy` deploys the blur service, then the site. Cloudflare Builds only lets a build deploy the Worker it is
connected to (`WRANGLER_CI_OVERRIDE_NAME`, `WRANGLER_CI_MATCH_TAG`). The script clears both for the blur service only, so
check the `name` in `cloudflare/blur/wrangler.jsonc` before changing it: a wrong one would overwrite another Worker.

`npm run cf:build` builds, `npm run cf:preview` runs the build locally (Linux or WSL).
