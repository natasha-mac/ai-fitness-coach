-- Menstrual cycle tracking (opt-in, female users).
-- Period events live in the unified logs table (type 'period') so they inherit
-- RLS, export, and delete-cascade for free. A per-user opt-in flag controls
-- whether any of the cycle UI / AI adaptation appears.

alter table public.logs drop constraint if exists logs_type_check;
alter table public.logs add constraint logs_type_check
  check (type in ('meal', 'workout', 'sleep', 'weight', 'activity', 'note', 'water', 'period'));

alter table public.profiles
  add column if not exists cycle_tracking boolean not null default false;
