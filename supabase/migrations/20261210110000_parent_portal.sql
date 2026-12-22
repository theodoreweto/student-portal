-- Parent/guardian portal support (additive).

create table if not exists public.parents (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  email text,
  phone text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.parents enable row level security;

drop policy if exists "Parents can read own parent row" on public.parents;
create policy "Parents can read own parent row"
  on public.parents for select to authenticated
  using (user_id = (select auth.uid()) and is_active = true);

revoke all on public.parents from anon, authenticated;
grant select on public.parents to authenticated;

create table if not exists public.parent_student_links (
  id uuid primary key default gen_random_uuid(),
  parent_user_id uuid not null references public.parents (user_id) on delete cascade,
  student_user_id uuid not null references public.student_profiles (user_id) on delete cascade,
  relationship text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (parent_user_id, student_user_id)
);

alter table public.parent_student_links enable row level security;

drop policy if exists "Parents can read own links" on public.parent_student_links;
create policy "Parents can read own links"
  on public.parent_student_links for select to authenticated
  using (parent_user_id = (select auth.uid()));

revoke all on public.parent_student_links from anon, authenticated;
grant select on public.parent_student_links to authenticated;

create index if not exists parent_links_parent_idx on public.parent_student_links (parent_user_id, is_active);
create index if not exists parent_links_student_idx on public.parent_student_links (student_user_id, is_active);
