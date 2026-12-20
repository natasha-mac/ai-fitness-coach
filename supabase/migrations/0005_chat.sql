-- Post-v1: free-form AI check-in chat history (FR backlog item 3).

create table public.chat_messages (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null check (role in ('user', 'assistant')),
  content    text not null,
  created_at timestamptz not null default now()
);

create index chat_messages_user_time on public.chat_messages (user_id, created_at);

alter table public.chat_messages enable row level security;

create policy "own rows" on public.chat_messages
  for all to authenticated
  using (user_id = (select auth.uid()) and public.is_allowed())
  with check (user_id = (select auth.uid()) and public.is_allowed());
