-- Harden HOD/teacher assignment model for results-management workflow.
-- Additive/safe: preserves existing rows.

alter table public.hods
  add column if not exists phone text;

alter table public.teacher_class_assignments
  add column if not exists academic_year text,
  add column if not exists programme text,
  add column if not exists is_active boolean not null default true,
  add column if not exists ended_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

-- Prevent duplicate active HOD assignments for the same department (case-insensitive).
-- If existing data conflicts, this index creation may fail; resolve duplicates before applying.
create unique index if not exists hods_one_active_per_department_idx
  on public.hods ((lower(trim(department))))
  where is_active = true and department is not null and trim(department) <> '';

-- Prevent duplicate active teacher assignment for same teacher/class/subject/semester.
-- Handles NULL semester_name (Postgres UNIQUE allows multiple NULLs).
create unique index if not exists teacher_assignment_active_unique_idx
  on public.teacher_class_assignments (
    teacher_user_id,
    lower(trim(class_name)),
    lower(trim(subject)),
    coalesce(lower(trim(semester_name)), '')
  )
  where is_active = true;

create index if not exists teacher_assignments_active_lookup_idx
  on public.teacher_class_assignments (teacher_user_id, is_active, class_name, subject, semester_name);

-- Helpful lookup for HOD department scoping.
create index if not exists student_profiles_form_dept_idx
  on public.student_profiles (form, department);
