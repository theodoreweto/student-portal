-- Allow a signed-in student to see the subjects and teachers assigned to their class/department.
-- Read-only, security definer; returns only rows relevant to the caller.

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
