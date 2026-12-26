-- Admin portal workflow: HOD department links, HOD result submissions,
-- admin approval/publication records, and role-based notifications.
-- Additive only; preserves all existing records.

alter table public.hods
  add column if not exists department_id uuid references public.departments (id) on delete set null;
alter table public.teachers
  add column if not exists department_id uuid references public.departments (id) on delete set null;
alter table public.student_profiles
  add column if not exists department_id uuid references public.departments (id) on delete set null;
alter table public.teacher_account_requests
  add column if not exists revision integer not null default 1;

create table if not exists public.result_submissions (
  id uuid primary key default gen_random_uuid(),
  submitted_by uuid not null references auth.users (id) on delete cascade,
  hod_department text not null,
  department_id uuid references public.departments (id) on delete set null,
  class_name text not null,
  subject text not null,
  semester_name text not null,
  academic_year text,
  grade_count integer not null default 0,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  review_comment text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  published_at timestamptz,
  published_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists result_submissions_status_idx
  on public.result_submissions (status, created_at desc);
create index if not exists result_submissions_dept_idx
  on public.result_submissions (hod_department, class_name, subject, semester_name);
create unique index if not exists result_submissions_one_pending_idx
  on public.result_submissions (class_name, subject, semester_name, coalesce(academic_year, ''))
  where status = 'pending';

create table if not exists public.result_submission_items (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.result_submissions (id) on delete cascade,
  grade_id uuid references public.student_grades (id) on delete set null,
  user_id uuid not null references auth.users (id) on delete cascade,
  student_id text,
  student_name text not null,
  assessment_score numeric,
  examination_score numeric,
  score numeric,
  grade_code text,
  created_at timestamptz not null default now()
);

create index if not exists result_submission_items_submission_idx
  on public.result_submission_items (submission_id);

create table if not exists public.result_approval_history (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.result_submissions (id) on delete cascade,
  action text not null check (action in ('submitted', 'admin_approved', 'admin_rejected', 'published')),
  actor_user_id uuid references auth.users (id) on delete set null,
  actor_role text not null,
  comment text,
  created_at timestamptz not null default now()
);

create index if not exists result_approval_history_created_idx
  on public.result_approval_history (created_at desc);

alter table public.student_grades
  add column if not exists hod_approved_at timestamptz,
  add column if not exists hod_approved_by uuid references auth.users (id) on delete set null,
  add column if not exists admin_approved_at timestamptz,
  add column if not exists admin_approved_by uuid references auth.users (id) on delete set null,
  add column if not exists submission_id uuid references public.result_submissions (id) on delete set null;

create index if not exists student_grades_submission_idx
  on public.student_grades (submission_id);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_role text not null check (recipient_role in ('admin', 'hod', 'teacher', 'student')),
  recipient_user_id uuid references auth.users (id) on delete cascade,
  recipient_department text,
  event_type text not null,
  title text not null,
  body text not null,
  link_view text,
  related_entity_type text,
  related_entity_id text,
  created_at timestamptz not null default now()
);

create index if not exists notifications_recipient_idx
  on public.notifications (recipient_role, recipient_user_id, recipient_department, created_at desc);

create table if not exists public.notification_reads (
  notification_id uuid not null references public.notifications (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, user_id)
);

-- Link existing text departments to the departments table where names match.
update public.hods h set department_id = d.id
  from public.departments d
  where h.department_id is null and lower(trim(h.department)) = lower(trim(d.name));
update public.teachers t set department_id = d.id
  from public.departments d
  where t.department_id is null and lower(trim(t.department)) = lower(trim(d.name));
update public.student_profiles p set department_id = d.id
  from public.departments d
  where p.department_id is null and lower(trim(p.department)) = lower(trim(d.name));

alter table public.result_submissions enable row level security;
alter table public.result_submission_items enable row level security;
alter table public.result_approval_history enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_reads enable row level security;

revoke all on public.result_submissions from anon, authenticated;
revoke all on public.result_submission_items from anon, authenticated;
revoke all on public.result_approval_history from anon, authenticated;
revoke all on public.notifications from anon, authenticated;
revoke all on public.notification_reads from anon, authenticated;

grant select, insert, update, delete on public.result_submissions to service_role;
grant select, insert, update, delete on public.result_submission_items to service_role;
grant select, insert, update, delete on public.result_approval_history to service_role;
grant select, insert, update, delete on public.notifications to service_role;
grant select, insert, update, delete on public.notification_reads to service_role;
