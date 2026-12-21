-- HOD (Head of Department) portal.
create table if not exists public.hods (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  email text,
  department text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.hods enable row level security;

drop policy if exists "HODs can read own hod row" on public.hods;
create policy "HODs can read own hod row"
  on public.hods for select to authenticated
  using (user_id = (select auth.uid()) and is_active = true);

revoke all on public.hods from anon, authenticated;
grant select on public.hods to authenticated;
