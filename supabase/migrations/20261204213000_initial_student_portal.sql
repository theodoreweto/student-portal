create extension if not exists pgcrypto;

create table public.student_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  student_id text not null unique check (student_id ~ '^[A-Z0-9-]{3,30}$'),
  full_name text not null,
  initials text not null default '',
  admission_date date,
  programme text not null default '',
  current_level text not null default '',
  form text not null default '',
  gender text,
  hometown text,
  date_of_birth date,
  year_of_completion integer,
  student_phone text,
  guardian_name text,
  guardian_phone text,
  contact_email text,
  house text,
  avatar_url text,
  class_rank integer check (class_rank is null or class_rank > 0),
  class_size integer check (class_size is null or class_size > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.academic_semesters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.student_profiles (user_id) on delete cascade,
  name text not null,
  week integer not null default 1 check (week > 0),
  total_weeks integer not null default 1 check (total_weeks > 0),
  average numeric(5,2),
  aggregate integer,
  next_exam_date date,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, name),
  check (week <= total_weeks),
  check (average is null or (average >= 0 and average <= 100))
);

create unique index academic_semesters_one_current_per_semester
  on public.academic_semesters (user_id)
  where is_current;

create table public.student_grades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.student_profiles (user_id) on delete cascade,
  semester_id uuid not null references public.academic_semesters (id) on delete cascade,
  subject text not null,
  assessment_score numeric(5,2),
  assessment_max numeric(5,2) not null default 30 check (assessment_max > 0),
  examination_score numeric(5,2),
  examination_max numeric(5,2) not null default 70 check (examination_max > 0),
  score numeric(6,2) generated always as (
    case
      when assessment_score is null or examination_score is null then null
      else assessment_score + examination_score
    end
  ) stored,
  grade_code text,
  class_average numeric(5,2),
  teacher_name text,
  teacher_comment text,
  is_published boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (user_id, semester_id, subject),
  check (assessment_score is null or (assessment_score >= 0 and assessment_score <= assessment_max)),
  check (examination_score is null or (examination_score >= 0 and examination_score <= examination_max)),
  check (class_average is null or (class_average >= 0 and class_average <= 100))
);

create table public.timetable_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.student_profiles (user_id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 5),
  period smallint not null check (period between 1 and 10),
  starts_at time not null,
  ends_at time not null,
  subject text not null,
  teacher_name text,
  entry_type text not null default 'lesson'
    check (entry_type in ('lesson', 'break', 'closing')),
  check (ends_at > starts_at),
  unique (user_id, weekday, period)
);

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.student_profiles (user_id) on delete cascade,
  semester_id uuid not null references public.academic_semesters (id) on delete cascade,
  week_number integer not null check (week_number > 0),
  subject text not null,
  present integer not null default 0 check (present >= 0),
  absent integer not null default 0 check (absent >= 0),
  updated_at timestamptz not null default now(),
  unique (user_id, semester_id, week_number, subject)
);

create table public.fee_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.student_profiles (user_id) on delete cascade,
  semester_id uuid references public.academic_semesters (id) on delete set null,
  description text not null,
  amount numeric(12,2) not null check (amount >= 0),
  amount_paid numeric(12,2) not null default 0 check (amount_paid >= 0 and amount_paid <= amount),
  note text,
  created_at timestamptz not null default now()
);

create table public.fee_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.student_profiles (user_id) on delete cascade,
  receipt_number text not null unique,
  amount numeric(12,2) not null check (amount > 0),
  payment_method text not null,
  status text not null check (status in ('pending', 'confirmed', 'failed', 'refunded')),
  provider_reference text unique,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.student_profiles (user_id) on delete cascade,
  category text not null default 'General',
  title text not null,
  body text not null,
  source text not null default '',
  published_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.announcement_reads (
  user_id uuid not null references public.student_profiles (user_id) on delete cascade,
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, announcement_id)
);

create table public.student_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.student_profiles (user_id) on delete cascade,
  subject text not null,
  title text not null,
  due_at timestamptz,
  status text not null default 'pending'
    check (status in ('pending', 'submitted', 'overdue')),
  submitted_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.student_preferences (
  user_id uuid primary key references public.student_profiles (user_id) on delete cascade,
  theme text not null default 'light' check (theme in ('light', 'dark')),
  notifications jsonb not null default
    '{"fees":true,"exams":true,"announcements":true,"assignments":true}'::jsonb,
  updated_at timestamptz not null default now()
);

create index academic_semesters_user_created_idx
  on public.academic_semesters (user_id, created_at desc);
create index student_grades_user_semester_idx
  on public.student_grades (user_id, semester_id);
create index timetable_entries_user_day_period_idx
  on public.timetable_entries (user_id, weekday, period);
create index attendance_records_user_semester_week_idx
  on public.attendance_records (user_id, semester_id, week_number desc);
create index fee_items_user_semester_idx
  on public.fee_items (user_id, semester_id);
create index fee_payments_user_paid_at_idx
  on public.fee_payments (user_id, paid_at desc);
create index student_assignments_user_due_idx
  on public.student_assignments (user_id, due_at);

alter table public.student_profiles enable row level security;
alter table public.academic_semesters enable row level security;
alter table public.student_grades enable row level security;
alter table public.timetable_entries enable row level security;
alter table public.attendance_records enable row level security;
alter table public.fee_items enable row level security;
alter table public.fee_payments enable row level security;
alter table public.announcements enable row level security;
alter table public.announcement_reads enable row level security;
alter table public.student_assignments enable row level security;
alter table public.student_preferences enable row level security;

create policy "Students can read their own profile"
  on public.student_profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Students can update their own contact details"
  on public.student_profiles for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Students can read their own semesters"
  on public.academic_semesters for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Students can read published grades for their account"
  on public.student_grades for select to authenticated
  using (user_id = (select auth.uid()) and is_published);
create policy "Students can read their own timetable"
  on public.timetable_entries for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Students can read their own attendance"
  on public.attendance_records for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Students can read their own fee items"
  on public.fee_items for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Students can read their own payment records"
  on public.fee_payments for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Students can read relevant announcements"
  on public.announcements for select to authenticated
  using (user_id is null or user_id = (select auth.uid()));
create policy "Students can read their own announcement status"
  on public.announcement_reads for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Students can mark relevant announcements as read"
  on public.announcement_reads for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.announcements a
      where a.id = announcement_id
        and (a.user_id is null or a.user_id = (select auth.uid()))
    )
  );
create policy "Students can update their own announcement status"
  on public.announcement_reads for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.announcements a
      where a.id = announcement_id
        and (a.user_id is null or a.user_id = (select auth.uid()))
    )
  );
create policy "Students can read their own assignments"
  on public.student_assignments for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Students can read their own preferences"
  on public.student_preferences for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Students can create their own preferences"
  on public.student_preferences for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Students can update their own preferences"
  on public.student_preferences for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.student_profiles, public.academic_semesters, public.student_grades,
  public.timetable_entries, public.attendance_records, public.fee_items,
  public.fee_payments, public.announcements, public.announcement_reads,
  public.student_assignments, public.student_preferences from anon, authenticated;

grant select on public.student_profiles, public.academic_semesters, public.student_grades,
  public.timetable_entries, public.attendance_records, public.fee_items,
  public.fee_payments, public.announcements, public.announcement_reads,
  public.student_assignments, public.student_preferences to authenticated;
grant update (student_phone, guardian_phone) on public.student_profiles to authenticated;
grant insert, update on public.announcement_reads to authenticated;
grant insert, update on public.student_preferences to authenticated;
