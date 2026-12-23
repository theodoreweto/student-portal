-- Department classes managed by HOD (additive). Preserves existing class_name text usage.
create table if not exists public.department_classes (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments (id) on delete cascade,
  name text not null,
  academic_year text,
  is_active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists department_classes_unique_idx
  on public.department_classes (department_id, lower(trim(name)), coalesce(trim(academic_year), ''));
create index if not exists department_classes_dept_idx
  on public.department_classes (department_id, is_active, name);

alter table public.department_classes enable row level security;
revoke all on public.department_classes from anon, authenticated;
grant select, insert, update, delete on public.department_classes to service_role;
