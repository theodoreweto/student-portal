-- Results workflow, staff management, and profile-view support.
-- Preserves existing data.

-- Departments are stored as text in existing schema; keep lightweight.
alter table public.student_profiles
  add column if not exists department text;

alter table public.teachers
  add column if not exists staff_id text,
  add column if not exists department text,
  add column if not exists status text not null default 'active';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'teachers_staff_id_key'
  ) then
    alter table public.teachers add constraint teachers_staff_id_key unique (staff_id);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'teachers_status_check'
  ) then
    alter table public.teachers add constraint teachers_status_check check (status in ('active','inactive'));
  end if;
end $$;

alter table public.hods
  add column if not exists staff_id text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'hods_staff_id_key'
  ) then
    alter table public.hods add constraint hods_staff_id_key unique (staff_id);
  end if;
end $$;

alter table public.teacher_class_assignments
  add column if not exists department text;

-- Results workflow on grades (one row per student/semester/subject already enforced).
alter table public.student_grades
  add column if not exists status text not null default 'draft',
  add column if not exists submitted_at timestamptz,
  add column if not exists submitted_by uuid references auth.users(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists review_comment text,
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users(id),
  add column if not exists published_at timestamptz,
  add column if not exists published_by uuid references auth.users(id);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'student_grades_status_check'
  ) then
    alter table public.student_grades
      add constraint student_grades_status_check
      check (status in ('draft','submitted','under_review','rejected','approved','published'));
  end if;
end $$;

-- Backfill workflow status from legacy is_published flag.
update public.student_grades
set status = case when is_published then 'published' else 'draft' end
where status is null
   or (status = 'draft' and is_published = true)
   or (status = 'published' and is_published = false);

-- Keep is_published in sync for existing student RLS/read paths.
create or replace function public.sync_student_grade_publication()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'published' then
    new.is_published := true;
    if new.published_at is null then new.published_at := now(); end if;
  else
    new.is_published := false;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_sync_student_grade_publication on public.student_grades;
create trigger trg_sync_student_grade_publication
before insert or update on public.student_grades
for each row execute function public.sync_student_grade_publication();

-- Audit trail for result workflow actions.
create table if not exists public.result_workflow_audit (
  id uuid primary key default gen_random_uuid(),
  grade_id uuid references public.student_grades(id) on delete cascade,
  user_id uuid not null references public.student_profiles(user_id) on delete cascade,
  semester_id uuid not null references public.academic_semesters(id) on delete cascade,
  subject text not null,
  action text not null check (action in ('draft_saved','submitted','under_review','rejected','approved','published','unpublished')),
  actor_user_id uuid references auth.users(id),
  actor_role text,
  comment text,
  created_at timestamptz not null default now()
);

alter table public.result_workflow_audit enable row level security;
revoke all on public.result_workflow_audit from anon, authenticated;
grant select, insert on public.result_workflow_audit to service_role;

create index if not exists result_workflow_audit_grade_idx on public.result_workflow_audit (grade_id, created_at desc);
create index if not exists result_workflow_audit_subject_idx on public.result_workflow_audit (user_id, semester_id, subject, created_at desc);

-- Helpful indexes for staff/admin views.
create index if not exists teachers_department_idx on public.teachers (department);
create index if not exists hods_department_idx on public.hods (department);
create index if not exists teacher_assignments_lookup_idx on public.teacher_class_assignments (teacher_user_id, class_name, subject, semester_name);
create index if not exists student_profiles_department_idx on public.student_profiles (department);
create index if not exists student_grades_status_idx on public.student_grades (status);
