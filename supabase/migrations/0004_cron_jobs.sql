-- Runs due scheduled jobs every minute. The bearer token is read from Vault
-- (secret 'cron_secret', equal to the site's CRON_SECRET), never stored here.
-- Create the secret once, outside migrations:
--   select vault.create_secret('<CRON_SECRET>', 'cron_secret');
-- To change it later: select vault.update_secret(id, '<new>') with the id from vault.secrets.
select cron.schedule(
  'run-scheduled-jobs',
  '* * * * *',
  $$
  select net.http_get(
    url := 'https://www.meethabesha.com/api/cron',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    timeout_milliseconds := 60000
  );
  $$
);

-- Keeps pg_cron's run history small on the free tier.
select cron.schedule(
  'purge-cron-history',
  '17 3 * * *',
  $$ delete from cron.job_run_details where end_time < now() - interval '3 days' $$
);
