-- Ensure officially published results are visible in the student portal's current semester,
-- and allow result_submissions to record a 'published' status.

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'result_submissions_status_check') then
    alter table public.result_submissions drop constraint result_submissions_status_check;
  end if;
  alter table public.result_submissions
    add constraint result_submissions_status_check
    check (status in ('pending', 'approved', 'rejected', 'published'));
end $$;

-- Sync legacy published grades (status vs is_published).
update public.student_grades
set is_published = true
where status = 'published' and is_published = false;

update public.student_grades
set status = 'published'
where is_published = true and status <> 'published';

-- Mark already published submissions with the published status.
update public.result_submissions
set status = 'published'
where published_at is not null and status = 'approved';

-- Make the most recently published semester current for each student with published grades.
with pub as (
  select distinct on (user_id) user_id, semester_id
  from public.student_grades
  where is_published = true and semester_id is not null
  order by user_id, published_at desc nulls last, updated_at desc nulls last
)
update public.academic_semesters t
set is_current = false
from pub
where t.user_id = pub.user_id
  and t.is_current = true
  and t.id <> pub.semester_id;

with pub as (
  select distinct on (user_id) user_id, semester_id
  from public.student_grades
  where is_published = true and semester_id is not null
  order by user_id, published_at desc nulls last, updated_at desc nulls last
)
update public.academic_semesters t
set is_current = true
from pub
where t.user_id = pub.user_id
  and t.id = pub.semester_id
  and t.is_current = false;
