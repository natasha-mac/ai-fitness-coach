-- M4: allow 'water' logs (voice can log water intake — FR-5.2).
-- Sleep, activity and note types already exist from 0001.

alter table public.logs drop constraint if exists logs_type_check;
alter table public.logs add constraint logs_type_check
  check (type in ('meal', 'workout', 'sleep', 'weight', 'activity', 'note', 'water'));
