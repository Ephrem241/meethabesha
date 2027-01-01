# Hosting on Cloudflare

The site runs on Cloudflare Workers at https://www.meethabesha.com. It needs the **Workers Paid** plan (from $5/month): the
free plan allows 10 ms of CPU per request, and one password check needs about 100 ms.

| Part | What it is |
| --- | --- |
| `meethabesha` ([`wrangler.jsonc`](../wrangler.jsonc)) | The website, built with OpenNext, run near the database (Dublin). Its cron trigger runs `/api/cron` every minute. |
| `meethabesha-blur` ([`cloudflare/blur/`](../cloudflare/blur/)) | Private Worker with a container that runs the face-blur engine (`convex/imaging/engine.ts`). It starts on demand, sleeps after a minute, has no public URL and no internet access. |
| `meethabesha-next-cache` | R2 bucket for cached pages. Separate from the photo bucket. |

Good to know:

- Photos load straight from R2 without resizing. Signed photo URLs change, so paid resizing would bill each new URL.
- New photos are blurred by the next cron run, so within about a minute plus processing time.
- Each request opens its own database connections (`lib/server/runtime/sql.ts`); Workers can't share them.

## Setup

- **Deploys:** Cloudflare Builds (the Worker → Settings → Builds) builds the default branch (`ccr-8e52bf2b-sbwvl5`) with
  `npm run cf:build` and deploys it with `npm run cf:deploy`. The GitHub workflow **Deploy to Cloudflare** is an alternative; it
  needs the repository secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `DATABASE_URL`. Don't deploy from a
  computer that has `.env.local`: the build would copy its values into the Worker.
- **Variables:** the table in the [README](../README.md#environment-variables), set with
  `npx wrangler secret put <NAME> --name meethabesha`.
- **Domain:** `www.meethabesha.com` is a custom domain of the Worker. A redirect rule sends `meethabesha.com` to it; the `@`
  record (`192.0.2.1`, proxied) is only a placeholder for that rule. "Always Use HTTPS" is on.
- **Email DNS:** the `MX` record on `@`, the `send` CNAME, and the `resend._domainkey` and `_dmarc` TXT records, all
  "DNS only".

## Commands

`npm run cf:deploy` deploys the blur service, then the site. Cloudflare Builds only lets a build deploy the Worker it is
connected to (`WRANGLER_CI_OVERRIDE_NAME`, `WRANGLER_CI_MATCH_TAG`). The script clears both for the blur service only, so
check the `name` in `cloudflare/blur/wrangler.jsonc` before changing it: a wrong one would overwrite another Worker.

`npm run cf:build` builds, `npm run cf:preview` runs the build locally (Linux or WSL).
