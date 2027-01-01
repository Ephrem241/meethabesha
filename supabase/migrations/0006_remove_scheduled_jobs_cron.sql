-- The Cloudflare Worker's cron trigger runs /api/cron now (wrangler.jsonc), so the
-- pg_cron job from 0004 is no longer needed.
select cron.unschedule(jobname) from cron.job where jobname = 'run-scheduled-jobs';
