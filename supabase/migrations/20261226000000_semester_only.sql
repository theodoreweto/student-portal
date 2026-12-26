-- ATI runs Semester 1 and Semester 2 only. Convert legacy "term" schema/data to semesters.
-- Additive/coordinated migration: safe on the existing live project and idempotent on fresh projects.

-- 1. Convert legacy semester labels in all tables that store them.
do $$
declare
  tbl text;
  col text;
begin
  for tbl, col in
    select * from (values
      ('teacher_class_assignments', 'term_name'),
      ('teacher_account_requests', 'term_name'),
      ('result_submissions', 'term_name'),
      ('result_upload_batches', 'term_name'),
      ('result_corrections', 'term_name'),
      ('result_audit_logs', 'term_name')
    ) as v(t, c)
  loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = tbl and column_name = col) then
      execute format('update public.%I set %I = %L where %I = %L', tbl, col, 'Semester 1', col, 'First Term');
      execute format('update public.%I set %I = %L where %I in (%L, %L)', tbl, col, 'Semester 2', col, 'Second Term', 'Third Term');
    end if;
  end loop;
end $$;

-- 2. Normalise per-student academic semester rows before renaming.
do $$
declare
  r record;
  target text;
begin
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'academic_terms') then
    return;
  end if;

  -- Delete legacy Third Term rows only when nothing references them.
  for r in select id from public.academic_terms where name = 'Third Term' loop
    if not exists (select 1 from public.student_grades where term_id = r.id)
       and not exists (select 1 from public.attendance_records where term_id = r.id)
       and not exists (select 1 from public.fee_items where term_id = r.id)
       and not exists (select 1 from public.result_workflow_audit where term_id = r.id) then
      delete from public.academic_terms where id = r.id;
    else
      update public.academic_terms set name = 'Semester 2' where id = r.id;
    end if;
  end loop;

  -- First Term -> Semester 1; Second Term -> Semester 2 (merge duplicates if any).
  for r in select id, user_id, name from public.academic_terms where name in ('First Term', 'Second Term') loop
    target := case when r.name = 'First Term' then 'Semester 1' else 'Semester 2' end;
    if exists (select 1 from public.academic_terms where user_id = r.user_id and name = target and id <> r.id) then
      -- Prefer the existing Semester row; move linked records where no conflict exists.
      update public.student_grades g set term_id = (
        select id from public.academic_terms where user_id = r.user_id and name = target and id <> r.id limit 1
      ) where g.term_id = r.id
        and not exists (
          select 1 from public.student_grades g2
          join public.academic_terms t2 on t2.id = g2.term_id
          where t2.user_id = r.user_id and t2.name = target and g2.subject = g.subject
        );
      update public.attendance_records a set term_id = (
        select id from public.academic_terms where user_id = r.user_id and name = target and id <> r.id limit 1
      ) where a.term_id = r.id;
      update public.fee_items f set term_id = (
        select id from public.academic_terms where user_id = r.user_id and name = target and id <> r.id limit 1
      ) where f.term_id = r.id;
      update public.result_workflow_audit w set term_id = (
        select id from public.academic_terms where user_id = r.user_id and name = target and id <> r.id limit 1
      ) where w.term_id = r.id;
      delete from public.academic_terms where id = r.id
        and not exists (select 1 from public.student_grades where term_id = r.id);
    else
      update public.academic_terms set name = target where id = r.id;
    end if;
  end loop;
end $$;

-- 3. Rename the table and columns (only on the legacy schema).
do $$
declare
  t text;
  c text;
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'academic_terms') then
    alter table public.academic_terms rename to academic_semesters;
    alter index if exists public.academic_terms_one_current_per_student rename to academic_semesters_one_current_per_semester;
    alter index if exists public.academic_terms_user_created_idx rename to academic_semesters_user_created_idx;
  end if;

  for t, c in
    select * from (values
      ('student_grades', 'term_id'),
      ('attendance_records', 'term_id'),
      ('fee_items', 'term_id'),
      ('result_workflow_audit', 'term_id'),
      ('teacher_class_assignments', 'term_name'),
      ('teacher_account_requests', 'term_name'),
      ('result_submissions', 'term_name'),
      ('result_upload_batches', 'term_name'),
      ('result_corrections', 'term_name'),
      ('result_audit_logs', 'term_name')
    ) as v(tb, cl)
  loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = c) then
      execute format('alter table public.%I rename column %I to %I', t, c, replace(c, 'term', 'semester'));
    end if;
  end loop;

  -- Rename indexes and RLS policy labels.
  alter index if exists public.student_grades_user_term_idx rename to student_grades_user_semester_idx;
  alter index if exists public.attendance_records_user_term_week_idx rename to attendance_records_user_semester_week_idx;
  alter index if exists public.fee_items_user_term_idx rename to fee_items_user_semester_idx;
  begin
    alter policy "Students can read their own terms" on public.academic_semesters rename to "Students can read their own semesters";
  exception when undefined_object then null;
  end;
end $$;

-- 4. Refresh the student subjects RPC so it uses semester naming.
drop function if exists public.get_my_subjects_and_teachers();
create or replace function public.get_my_subjects_and_teachers()
returns table (
  class_name text,
  subject text,
  semester_name text,
  teacher_name text,
  teacher_email text,
  department text,
  academic_year text
)
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select p.user_id, p.form, p.department
    from public.student_profiles p
    where p.user_id = auth.uid()
      and p.deleted_at is null
    limit 1
  )
  select
    a.class_name,
    a.subject,
    a.semester_name,
    coalesce(t.full_name, 'Teacher not assigned') as teacher_name,
    t.email as teacher_email,
    a.department,
    a.academic_year
  from public.teacher_class_assignments a
  join me on true
  left join public.teachers t
    on t.user_id = a.teacher_user_id
   and t.is_active = true
   and coalesce(t.approval_status, 'approved') = 'approved'
  where a.is_active = true
    and (
      (me.form is not null and trim(me.form) <> '' and a.class_name = me.form)
      or (me.department is not null and trim(me.department) <> '' and a.department = me.department and (me.form is null or trim(me.form) = ''))
    )
  order by a.subject, a.class_name, a.semester_name, teacher_name;
$$;

revoke all on function public.get_my_subjects_and_teachers() from public;
grant execute on function public.get_my_subjects_and_teachers() to authenticated;
