-- Nightly batch scheduling via pg_cron + pg_net (PRD §8: Supabase cron).
-- Vercel Hobby cron is limited to 2 once-daily jobs with loose timing, so the
-- database scheduler calls our endpoint instead.
--
-- BEFORE RUNNING: replace the two placeholders below —
--   <APP_URL>      e.g. https://fitness-app-xyz.vercel.app
--   <CRON_SECRET>  the value of CRON_SECRET in Vercel env vars
--
-- Runs at 22:00 IST (16:30 UTC) every night: processes queued logs, rebuilds
-- the AI state doc, generates tomorrow's plan.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'nightly-plan',
  '30 16 * * *',
  $$
  select net.http_post(
    url := '<APP_URL>/api/cron/nightly',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', '<CRON_SECRET>'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 290000
  );
  $$
);

-- To inspect: select * from cron.job;
-- To remove:  select cron.unschedule('nightly-plan');
