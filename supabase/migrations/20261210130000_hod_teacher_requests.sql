-- HOD-submitted teacher account requests requiring admin approval.
create table if not exists public.teacher_account_requests (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid not null references auth.users(id) on delete cascade,
  hod_department text,
  full_name text not null,
  staff_id text,
  email text not null,
  phone text,
  department text,
  notes text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  approved_teacher_user_id uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists teacher_account_requests_status_idx on public.teacher_account_requests (status, created_at desc);
create index if not exists teacher_account_requests_requested_by_idx on public.teacher_account_requests (requested_by, created_at desc);

alter table public.teacher_account_requests enable row level security;
revoke all on public.teacher_account_requests from anon, authenticated;
grant select, insert, update on public.teacher_account_requests to service_role;
