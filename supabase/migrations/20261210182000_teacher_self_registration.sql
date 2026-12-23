-- Teacher self-registration + admin approval workflow (additive).
-- Preserves existing teacher records and HOD-submitted teacher requests.

alter table public.teachers
  add column if not exists approval_status text,
  add column if not exists registration_source text,
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users(id) on delete set null,
  add column if not exists rejected_reason text,
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_by uuid references auth.users(id) on delete set null;

update public.teachers
set approval_status = case
  when coalesce(status, 'active') = 'suspended' then 'suspended'
  when coalesce(is_active, true) = false and coalesce(status, '') = 'rejected' then 'rejected'
  when coalesce(is_active, true) = false then 'suspended'
  else 'approved'
end
where approval_status is null or btrim(approval_status) = '';

alter table public.teachers alter column approval_status set default 'pending';
update public.teachers set approval_status = 'pending' where approval_status is null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'teachers_approval_status_chk') then
    alter table public.teachers
      add constraint teachers_approval_status_chk
      check (approval_status in ('pending', 'approved', 'rejected', 'suspended'));
  end if;
end $$;

create index if not exists teachers_approval_status_idx on public.teachers (approval_status, created_at desc);

-- Teacher self-registration requests (separate from HOD-submitted teacher_account_requests).
create table if not exists public.teacher_self_registrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade unique,
  full_name text not null,
  staff_id text,
  email text not null,
  phone text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'suspended')),
  admin_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists teacher_self_registrations_status_idx on public.teacher_self_registrations (status, created_at desc);

-- Enforce admin approval in RLS (in addition to Edge Function checks).
drop policy if exists "Teachers can read own teacher row" on public.teachers;
create policy "Teachers can read own teacher row"
  on public.teachers for select to authenticated
  using (user_id = (select auth.uid()) and is_active = true and approval_status = 'approved');

drop policy if exists "Teachers can read own assignments" on public.teacher_class_assignments;
create policy "Teachers can read own assignments"
  on public.teacher_class_assignments for select to authenticated
  using (
    teacher_user_id = (select auth.uid())
    and exists (
      select 1 from public.teachers t
      where t.user_id = (select auth.uid()) and t.is_active and t.approval_status = 'approved'
    )
  );

alter table public.teacher_self_registrations enable row level security;
revoke all on public.teacher_self_registrations from anon, authenticated;
grant select, insert, update, delete on public.teacher_self_registrations to service_role;

-- Extend department_classes for class creation form.
alter table public.department_classes
  add column if not exists class_level text,
  add column if not exists capacity integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'department_classes_capacity_chk') then
    alter table public.department_classes
      add constraint department_classes_capacity_chk check (capacity is null or capacity >= 0);
  end if;
end $$;
