-- HOD-created teacher/student requests with course assignment, approved by admin.
-- Additive and preserves existing data.

alter table public.teacher_account_requests
  add column if not exists programme text,
  add column if not exists class_name text,
  add column if not exists subject text,
  add column if not exists semester_name text,
  add column if not exists academic_year text;

create table if not exists public.student_account_requests (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid not null references auth.users(id) on delete cascade,
  hod_department text,
  full_name text not null,
  date_of_birth date,
  gender text,
  phone text,
  contact_email text,
  hometown text,
  guardian_name text,
  guardian_phone text,
  guardian_email text,
  department text,
  programme text,
  class_name text,
  house text,
  notes text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  approved_student_user_id uuid references auth.users(id),
  approved_student_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists student_account_requests_status_idx
  on public.student_account_requests (status, created_at desc);
create index if not exists student_account_requests_requested_by_idx
  on public.student_account_requests (requested_by, created_at desc);

alter table public.student_account_requests enable row level security;
revoke all on public.student_account_requests from anon, authenticated;
grant select, insert, update on public.student_account_requests to service_role;
