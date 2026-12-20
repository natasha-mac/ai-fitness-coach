-- M1 foundation schema for the personal AI fitness coach.
-- Run this in the Supabase SQL editor (or `supabase db push`).
-- Every table is keyed by user_id with row-level security (FR-10.1),
-- and every policy additionally requires the signed-in email to be on
-- the allow-list (FR-1.3) — defense in depth on top of the app-layer gate.

-- ---------------------------------------------------------------------------
-- Allow-list + gate function
-- ---------------------------------------------------------------------------

create table public.allowed_emails (
  email      text primary key,
  note       text,
  created_at timestamptz not null default now()
);

-- RLS on with no policies: clients can never read or write the allow-list.
-- The security-definer function below is the only sanctioned way to consult it.
alter table public.allowed_emails enable row level security;

create or replace function public.is_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.allowed_emails
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

grant execute on function public.is_allowed() to authenticated, anon;

-- Seed the primary user: replace with your own Google account email.
insert into public.allowed_emails (email, note)
values ('your-email@example.com', 'primary user')
on conflict (email) do nothing;

-- ---------------------------------------------------------------------------
-- updated_at helper
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  email           text not null,
  display_name    text,
  timezone        text not null default 'Asia/Kolkata',
  onboarding_step text not null default 'not_started',
  onboarding      jsonb not null default '{}'::jsonb,
  strictness      text check (strictness in ('strict', 'flexible', 'nudge')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create table public.measurements (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  taken_on     date not null,
  weight_kg    numeric(5, 2),
  waist_cm     numeric(5, 1),
  hip_cm       numeric(5, 1),
  chest_cm     numeric(5, 1),
  arm_cm       numeric(5, 1),
  body_fat_pct numeric(4, 1),
  source       text not null default 'manual' check (source in ('manual', 'voice')),
  created_at   timestamptz not null default now()
);

create index measurements_user_date on public.measurements (user_id, taken_on);

create table public.photos (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  kind          text not null check (kind in ('body_front', 'body_side', 'body_back', 'calibration', 'meal', 'other')),
  storage_path  text not null unique,
  taken_at      timestamptz not null default now(),
  archive_after date,
  archived_at   timestamptz,
  meta          jsonb not null default '{}'::jsonb
);

create index photos_user_kind on public.photos (user_id, kind);

create table public.daily_plans (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  plan_date  date not null,
  plan       jsonb not null,
  rationale  text,
  status     text not null default 'active' check (status in ('active', 'carried_forward', 'superseded')),
  model      text,
  created_at timestamptz not null default now(),
  unique (user_id, plan_date)
);

create table public.logs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  log_date   date not null,
  type       text not null check (type in ('meal', 'workout', 'sleep', 'weight', 'activity', 'note')),
  payload    jsonb not null default '{}'::jsonb,
  source     text not null default 'tap' check (source in ('tap', 'text', 'voice', 'photo')),
  photo_id   uuid references public.photos (id) on delete set null,
  ai_status  text not null default 'none' check (ai_status in ('none', 'pending', 'processed', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index logs_user_date on public.logs (user_id, log_date);

create trigger logs_updated_at
  before update on public.logs
  for each row execute function public.set_updated_at();

create table public.user_state (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  state_doc        text not null default '',
  hand_calibration jsonb,
  updated_at       timestamptz not null default now()
);

create trigger user_state_updated_at
  before update on public.user_state
  for each row execute function public.set_updated_at();

create table public.ai_usage (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  called_at     timestamptz not null default now(),
  purpose       text not null,
  model         text not null,
  input_tokens  integer not null default 0,
  output_tokens integer not null default 0,
  est_cost_inr  numeric(10, 4) not null default 0,
  status        text not null default 'ok' check (status in ('ok', 'error', 'timeout'))
);

create index ai_usage_user_time on public.ai_usage (user_id, called_at);

create table public.summaries (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  period       text not null check (period in ('week', 'month')),
  period_start date not null,
  content      jsonb not null,
  created_at   timestamptz not null default now(),
  unique (user_id, period, period_start)
);

create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  endpoint   text not null unique,
  keys       jsonb not null,
  created_at timestamptz not null default now()
);

create table public.reminder_prefs (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  prefs        jsonb not null default '{"morning_plan": true, "workout": true, "meal_nudge": true, "evening": true}'::jsonb,
  quiet_start  time not null default '22:00',
  quiet_end    time not null default '07:00',
  workout_time time,
  updated_at   timestamptz not null default now()
);

create trigger reminder_prefs_updated_at
  before update on public.reminder_prefs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row-level security: own rows only, and only for allow-listed accounts
-- ---------------------------------------------------------------------------

alter table public.profiles           enable row level security;
alter table public.measurements       enable row level security;
alter table public.photos             enable row level security;
alter table public.daily_plans        enable row level security;
alter table public.logs               enable row level security;
alter table public.user_state         enable row level security;
alter table public.ai_usage           enable row level security;
alter table public.summaries          enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.reminder_prefs     enable row level security;

create policy "own rows" on public.profiles
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_allowed())
  with check (user_id = (select auth.uid()) and public.is_allowed());

create policy "own rows" on public.measurements
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_allowed())
  with check (user_id = (select auth.uid()) and public.is_allowed());

create policy "own rows" on public.photos
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_allowed())
  with check (user_id = (select auth.uid()) and public.is_allowed());

create policy "own rows" on public.daily_plans
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_allowed())
  with check (user_id = (select auth.uid()) and public.is_allowed());

create policy "own rows" on public.logs
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_allowed())
  with check (user_id = (select auth.uid()) and public.is_allowed());

create policy "own rows" on public.user_state
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_allowed())
  with check (user_id = (select auth.uid()) and public.is_allowed());

create policy "own rows" on public.ai_usage
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_allowed())
  with check (user_id = (select auth.uid()) and public.is_allowed());

create policy "own rows" on public.summaries
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_allowed())
  with check (user_id = (select auth.uid()) and public.is_allowed());

create policy "own rows" on public.push_subscriptions
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_allowed())
  with check (user_id = (select auth.uid()) and public.is_allowed());

create policy "own rows" on public.reminder_prefs
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_allowed())
  with check (user_id = (select auth.uid()) and public.is_allowed());

-- ---------------------------------------------------------------------------
-- Private photo storage (C4): bucket is private, paths start with the
-- owner's user id, and access requires ownership + allow-list membership.
-- Files are only ever viewed through short-lived signed URLs.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('photos', 'photos', false)
on conflict (id) do nothing;

create policy "own photos select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.is_allowed()
  );

create policy "own photos insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.is_allowed()
  );

create policy "own photos update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.is_allowed()
  );

create policy "own photos delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.is_allowed()
  );
