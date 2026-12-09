-- Flowlane kanban: boards, columns, tasks, activity.
-- Applied to the Meska_Claude project (ref mdatlmqnppkxcrhguaqd) on 2026-12-09.
-- IDs are text because the client generates them (uid()).

create table public.boards (
  id          text primary key,
  name        text not null,
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.board_columns (
  id          text primary key,
  board_id    text not null references public.boards(id) on delete cascade,
  title       text not null,
  position    integer not null default 0,
  collapsed   boolean not null default false
);
create index board_columns_board_id_idx on public.board_columns(board_id);

create table public.tasks (
  id          text primary key,
  board_id    text not null references public.boards(id) on delete cascade,
  column_id   text not null references public.board_columns(id) on delete cascade,
  position    integer not null default 0,
  title       text not null,
  description text not null default '',
  priority    text not null default 'medium' check (priority in ('urgent','high','medium','low')),
  assignee    text,
  due         date,
  labels      text[] not null default '{}',
  checklist   jsonb not null default '[]'::jsonb,
  comments    jsonb not null default '[]'::jsonb,
  attachments jsonb not null default '[]'::jsonb,
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index tasks_board_id_idx  on public.tasks(board_id);
create index tasks_column_id_idx on public.tasks(column_id);

create table public.activity (
  id          text primary key,
  board_id    text not null references public.boards(id) on delete cascade,
  who         text,
  text        text not null,
  at          timestamptz not null default now()
);
create index activity_board_id_at_idx on public.activity(board_id, at desc);

-- Row Level Security: the app has no sign-in yet, so the browser uses the
-- publishable (anon) key and these policies allow full access to it.
alter table public.boards        enable row level security;
alter table public.board_columns enable row level security;
alter table public.tasks         enable row level security;
alter table public.activity      enable row level security;

create policy "Public full access" on public.boards        for all to anon, authenticated using (true) with check (true);
create policy "Public full access" on public.board_columns for all to anon, authenticated using (true) with check (true);
create policy "Public full access" on public.tasks         for all to anon, authenticated using (true) with check (true);
create policy "Public full access" on public.activity      for all to anon, authenticated using (true) with check (true);

grant select, insert, update, delete on public.boards, public.board_columns, public.tasks, public.activity to anon, authenticated;
