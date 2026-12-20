-- M4: reminder idempotency table + the 30-minute reminder cron.
-- BEFORE RUNNING: replace <APP_URL> and <CRON_SECRET> (same values as 0002).

create table if not exists public.reminders_sent (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind    text not null,
  sent_on date not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, sent_on)
);

alter table public.reminders_sent enable row level security;

-- Only the service role (cron) touches this table; users never read it.
create policy "own rows" on public.reminders_sent
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_allowed())
  with check (user_id = (select auth.uid()) and public.is_allowed());

select cron.schedule(
  'reminders',
  '*/30 * * * *',
  $$
  select net.http_post(
    url := '<APP_URL>/api/cron/reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', '<CRON_SECRET>'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 110000
  );
  $$
);
