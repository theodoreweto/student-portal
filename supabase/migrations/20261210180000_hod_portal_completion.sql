-- HOD portal completion: class management fields and student request correction/resubmission.
-- Additive; preserves existing records.

alter table public.department_classes
  add column if not exists level text,
  add column if not exists stream text,
  add column if not exists status text not null default 'active',
  add column if not exists updated_by uuid references auth.users(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'department_classes_status_chk'
  ) then
    alter table public.department_classes
      add constraint department_classes_status_chk check (status in ('active', 'inactive', 'archived'));
  end if;
end $$;

update public.department_classes
set status = case when coalesce(is_active, true) then 'active' else 'inactive' end
where status is null or status = '';

create index if not exists department_classes_status_idx
  on public.department_classes (department_id, status, name);

alter table public.student_account_requests
  add column if not exists revision integer not null default 1;

create index if not exists student_account_requests_revision_idx
  on public.student_account_requests (requested_by, revision desc);

create table if not exists public.notification_reads (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, user_id)
);

alter table public.notification_reads enable row level security;
revoke all on public.notification_reads from anon, authenticated;
grant select, insert, delete on public.notification_reads to service_role;
