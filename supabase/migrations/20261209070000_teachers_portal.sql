-- Teachers portal: teachers and class assignments.
create table if not exists public.teachers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  email text,
  phone text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.teacher_class_assignments (
  id uuid primary key default gen_random_uuid(),
  teacher_user_id uuid not null references public.teachers (user_id) on delete cascade,
  class_name text not null, -- matches student_profiles.form (e.g. Form 1 / Year 1)
  subject text not null,
  semester_name text, -- optional, matches academic_semesters.name
  created_at timestamptz not null default now(),
  unique (teacher_user_id, class_name, subject, semester_name)
);

alter table public.teachers enable row level security;
alter table public.teacher_class_assignments enable row level security;

drop policy if exists "Teachers can read own teacher row" on public.teachers;
create policy "Teachers can read own teacher row"
  on public.teachers for select to authenticated
  using (user_id = (select auth.uid()) and is_active = true);

drop policy if exists "Teachers can read own assignments" on public.teacher_class_assignments;
create policy "Teachers can read own assignments"
  on public.teacher_class_assignments for select to authenticated
  using (
    teacher_user_id = (select auth.uid())
    and exists (select 1 from public.teachers t where t.user_id = (select auth.uid()) and t.is_active)
  );

revoke all on public.teachers, public.teacher_class_assignments from anon, authenticated;
grant select on public.teachers, public.teacher_class_assignments to authenticated;

-- Allow service role full access (implicit), no extra grants needed.
