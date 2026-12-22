-- Academic structure: departments/programmes and department subjects/courses.
-- Additive. Keeps existing text-based department/programme fields for compatibility.

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists departments_name_unique_idx
  on public.departments ((lower(trim(name))));

alter table public.departments enable row level security;
revoke all on public.departments from anon, authenticated;
grant select, insert, update, delete on public.departments to service_role;

create table if not exists public.department_subjects (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments(id) on delete cascade,
  subject_name text not null,
  subject_code text,
  subject_type text not null default 'core', -- core | elective
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint department_subjects_type_check check (subject_type in ('core','elective'))
);

create unique index if not exists department_subjects_unique_idx
  on public.department_subjects (department_id, (lower(trim(subject_name))));

create index if not exists department_subjects_department_idx
  on public.department_subjects (department_id, is_active);

alter table public.department_subjects enable row level security;
revoke all on public.department_subjects from anon, authenticated;
grant select, insert, update, delete on public.department_subjects to service_role;
