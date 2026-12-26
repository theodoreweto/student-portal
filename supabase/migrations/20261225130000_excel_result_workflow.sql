-- Excel result workflow: configurable settings, examination status, upload batches,
-- correction audit, and additive support for the existing grades/submission flow.

begin;

-- 1) Configurable assessment + grading policy (admin-managed).
create table if not exists public.result_settings (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Default ATI result policy',
  assessment_max numeric(5,2) not null default 30 check (assessment_max > 0),
  examination_max numeric(5,2) not null default 70 check (examination_max > 0),
  pass_mark numeric(5,2),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (assessment_max + examination_max = 100)
);

create unique index if not exists result_settings_one_active_idx
  on public.result_settings (is_active)
  where is_active = true;

create table if not exists public.result_grade_bands (
  id uuid primary key default gen_random_uuid(),
  settings_id uuid not null references public.result_settings(id) on delete cascade,
  grade_code text not null,
  min_score numeric(5,2) not null check (min_score >= 0 and min_score <= 100),
  max_score numeric(5,2) not null check (max_score >= 0 and max_score <= 100),
  remark text,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (settings_id, grade_code),
  check (min_score <= max_score)
);

insert into public.result_settings (id, name, assessment_max, examination_max, is_active)
select '11111111-1111-4111-8111-111111111111'::uuid, 'Default ATI result policy', 30, 70, true
where not exists (select 1 from public.result_settings where is_active = true);

insert into public.result_grade_bands (settings_id, grade_code, min_score, max_score, remark, display_order)
select s.id, v.grade_code, v.min_score, v.max_score, v.remark, v.display_order
from public.result_settings s
join (values
  ('A1', 75::numeric, 100::numeric, 'Excellent', 1),
  ('B2', 70::numeric, 74::numeric, 'Very Good', 2),
  ('B3', 65::numeric, 69::numeric, 'Good', 3),
  ('C4', 60::numeric, 64::numeric, 'Credit', 4),
  ('C5', 55::numeric, 59::numeric, 'Credit', 5),
  ('C6', 50::numeric, 54::numeric, 'Credit', 6),
  ('D7', 45::numeric, 49::numeric, 'Pass', 7),
  ('E8', 40::numeric, 44::numeric, 'Pass', 8),
  ('F9', 0::numeric, 39::numeric, 'Fail', 9)
) as v(grade_code, min_score, max_score, remark, display_order) on true
where s.id = '11111111-1111-4111-8111-111111111111'::uuid
  and not exists (select 1 from public.result_grade_bands b where b.settings_id = s.id);

-- 2) Extend student_grades for examination status and correction tracking.
alter table public.student_grades
  add column if not exists examination_status text not null default 'Present',
  add column if not exists source text not null default 'manual',
  add column if not exists upload_batch_id uuid,
  add column if not exists correction_reason text,
  add column if not exists corrected_at timestamptz,
  add column if not exists corrected_by uuid references auth.users(id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'student_grades_exam_status_check') then
    alter table public.student_grades
      add constraint student_grades_exam_status_check
      check (examination_status in ('Present', 'Absent', 'Excused', 'Pending'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'student_grades_source_check') then
    alter table public.student_grades
      add constraint student_grades_source_check
      check (source in ('manual', 'excel_upload', 'correction'));
  end if;
end $$;

update public.student_grades
set examination_status = 'Present'
where examination_status is null or btrim(examination_status) = '';

create index if not exists student_grades_upload_batch_idx on public.student_grades (upload_batch_id);
create index if not exists student_grades_exam_status_idx on public.student_grades (examination_status);

-- 3) Upload batches (teacher Excel upload + validation record).
create table if not exists public.result_upload_batches (
  id uuid primary key default gen_random_uuid(),
  teacher_user_id uuid not null references auth.users(id) on delete cascade,
  department text,
  department_id uuid references public.departments(id) on delete set null,
  class_name text not null,
  subject text not null,
  semester_name text not null,
  academic_year text,
  file_name text not null,
  file_size_bytes integer,
  file_sha256 text,
  template_context text,
  status text not null default 'Draft'
    check (status in ('Draft', 'Submitted to HOD', 'Returned by HOD', 'HOD Approved', 'Returned by Administrator', 'Admin Approved', 'Published', 'Failed Validation')),
  row_count integer not null default 0,
  valid_row_count integer not null default 0,
  error_count integer not null default 0,
  errors_json jsonb not null default '[]'::jsonb,
  summary_json jsonb not null default '{}'::jsonb,
  parsed_rows_json jsonb,
  submitted_to_hod_at timestamptz,
  submitted_to_hod_by uuid references auth.users(id) on delete set null,
  hod_reviewed_at timestamptz,
  hod_reviewed_by uuid references auth.users(id) on delete set null,
  hod_comment text,
  admin_reviewed_at timestamptz,
  admin_reviewed_by uuid references auth.users(id) on delete set null,
  admin_comment text,
  published_at timestamptz,
  published_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists result_upload_batches_teacher_idx on public.result_upload_batches (teacher_user_id, created_at desc);
create index if not exists result_upload_batches_scope_idx on public.result_upload_batches (class_name, subject, semester_name, academic_year);
create index if not exists result_upload_batches_status_idx on public.result_upload_batches (status, created_at desc);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'student_grades_upload_batch_fk') then
    alter table public.student_grades
      add constraint student_grades_upload_batch_fk
      foreign key (upload_batch_id) references public.result_upload_batches(id) on delete set null;
  end if;
end $$;

-- 4) Per-row correction audit (never overwrite published values silently).
create table if not exists public.result_corrections (
  id uuid primary key default gen_random_uuid(),
  grade_id uuid references public.student_grades(id) on delete set null,
  batch_id uuid references public.result_upload_batches(id) on delete set null,
  submission_id uuid references public.result_submissions(id) on delete set null,
  student_user_id uuid references auth.users(id) on delete set null,
  student_id text,
  student_name text,
  class_name text,
  subject text,
  semester_name text,
  academic_year text,
  previous_assessment_score numeric(5,2),
  previous_examination_score numeric(5,2),
  previous_total_score numeric(6,2),
  previous_grade_code text,
  previous_examination_status text,
  new_assessment_score numeric(5,2),
  new_examination_score numeric(5,2),
  new_total_score numeric(6,2),
  new_grade_code text,
  new_examination_status text,
  reason text not null,
  status text not null default 'Pending Admin Approval'
    check (status in ('Pending Admin Approval', 'Approved', 'Rejected', 'Applied')),
  requested_by uuid references auth.users(id) on delete set null,
  requested_by_role text,
  requested_at timestamptz not null default now(),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  applied_by uuid references auth.users(id) on delete set null,
  applied_at timestamptz,
  decision_comment text,
  created_at timestamptz not null default now()
);

create index if not exists result_corrections_grade_idx on public.result_corrections (grade_id, requested_at desc);
create index if not exists result_corrections_status_idx on public.result_corrections (status, requested_at desc);

-- 5) Generic result audit log.
create table if not exists public.result_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_role text,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  class_name text,
  subject text,
  semester_name text,
  academic_year text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists result_audit_logs_entity_idx on public.result_audit_logs (entity_type, entity_id, created_at desc);
create index if not exists result_audit_logs_actor_idx on public.result_audit_logs (actor_user_id, created_at desc);

-- 6) RLS: service-role only (Edge Functions enforce business rules).
alter table public.result_settings enable row level security;
alter table public.result_grade_bands enable row level security;
alter table public.result_upload_batches enable row level security;
alter table public.result_corrections enable row level security;
alter table public.result_audit_logs enable row level security;

revoke all on public.result_settings from anon, authenticated;
revoke all on public.result_grade_bands from anon, authenticated;
revoke all on public.result_upload_batches from anon, authenticated;
revoke all on public.result_corrections from anon, authenticated;
revoke all on public.result_audit_logs from anon, authenticated;

grant select, insert, update, delete on public.result_settings to service_role;
grant select, insert, update, delete on public.result_grade_bands to service_role;
grant select, insert, update, delete on public.result_upload_batches to service_role;
grant select, insert, update, delete on public.result_corrections to service_role;
grant select, insert, update, delete on public.result_audit_logs to service_role;

commit;
