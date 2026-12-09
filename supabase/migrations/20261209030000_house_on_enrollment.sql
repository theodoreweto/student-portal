-- Allow storing house during enrollment.
create or replace function public.complete_admission_enrollment(
  p_actor_user_id uuid,
  p_application_id uuid,
  p_student_user_id uuid,
  p_house text default null
)
returns public.admission_applications
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  application_row public.admission_applications%rowtype;
  v_house text;
begin
  if not exists (
    select 1
    from public.admissions_staff s
    where s.user_id = p_actor_user_id
      and s.is_active
  ) then
    raise exception 'Active admissions staff required' using errcode = '42501';
  end if;

  v_house := nullif(trim(coalesce(p_house, '')), '');
  if v_house is not null and v_house not in ('Axorlu', 'Gbordzor', 'Wenya', 'Tamakloe') then
    raise exception 'Invalid house selection' using errcode = '22023';
  end if;

  select * into application_row
  from public.admission_applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;
  if application_row.status <> 'accepted' then
    raise exception 'Only accepted applications can be enrolled' using errcode = '22023';
  end if;
  if application_row.student_id is null then
    raise exception 'A Student ID must be assigned before enrollment' using errcode = '22023';
  end if;
  if application_row.student_user_id is not null then
    raise exception 'This application already has a student account' using errcode = '23505';
  end if;

  insert into public.student_profiles (
    user_id,
    student_id,
    full_name,
    initials,
    admission_date,
    programme,
    gender,
    hometown,
    date_of_birth,
    student_phone,
    guardian_name,
    guardian_phone,
    contact_email,
    house
  ) values (
    p_student_user_id,
    application_row.student_id,
    application_row.applicant_name,
    upper(left(trim(application_row.applicant_name), 1)),
    current_date,
    application_row.programme_choice,
    application_row.gender,
    application_row.home_address,
    application_row.date_of_birth,
    application_row.applicant_phone,
    application_row.guardian_name,
    application_row.guardian_phone,
    coalesce(application_row.applicant_email, application_row.guardian_email),
    v_house
  );

  update public.admission_applications
  set status = 'enrolled',
      student_user_id = p_student_user_id,
      enrolled_at = now(),
      reviewed_by = p_actor_user_id,
      updated_at = now()
  where id = p_application_id
  returning * into application_row;

  insert into public.admission_status_events (
    application_id, actor_user_id, previous_status, new_status, note
  ) values (
    p_application_id, p_actor_user_id, 'accepted', 'enrolled',
    'Student account and profile created'
  );

  return application_row;
end;
$$;

revoke all on function public.complete_admission_enrollment(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.complete_admission_enrollment(uuid, uuid, uuid, text) to service_role;
