-- Ensure every HOD with an assigned department name has a matching department_id.
-- Additive/backfill only: preserves all existing departments, HODs, and student records.

update public.hods h
set department_id = d.id
from public.departments d
where h.department_id is null
  and nullif(trim(h.department), '') is not null
  and lower(trim(h.department)) = lower(trim(d.name));

create index if not exists hods_department_id_idx
  on public.hods (department_id)
  where department_id is not null;

create index if not exists teachers_approval_status_idx
  on public.teachers (approval_status, is_active)
  where approval_status is not null;
