-- Allow admissions staff to update application details in review/enrolled states.
create or replace function public.admin_update_admission_application(
  p_actor_user_id uuid,
  p_application_id uuid,
  p_applicant_name text,
  p_date_of_birth date,
  p_gender text,
  p_applicant_phone text,
  p_applicant_email text,
  p_home_address text,
  p_guardian_name text,
  p_guardian_phone text,
  p_guardian_email text,
  p_previous_school text,
  p_programme_choice text,
  p_academic_results jsonb,
  p_house text,
  p_admission_year smallint default null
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

  if application_row.status not in ('submitted', 'under_review', 'enrolled') then
    raise exception 'Only submitted, under review, or enrolled applications can be edited' using errcode = '22023';
  end if;

  if p_admission_year is not null and (p_admission_year < 2000 or p_admission_year > 9999) then
    raise exception 'Invalid admission year' using errcode = '22023';
  end if;

  update public.admission_applications
  set
    applicant_name = trim(p_applicant_name),
    date_of_birth = p_date_of_birth,
    gender = nullif(trim(coalesce(p_gender, '')), ''),
    applicant_phone = nullif(trim(coalesce(p_applicant_phone, '')), ''),
    applicant_email = nullif(trim(coalesce(p_applicant_email, '')), ''),
    home_address = nullif(trim(coalesce(p_home_address, '')), ''),
    guardian_name = nullif(trim(coalesce(p_guardian_name, '')), ''),
    guardian_phone = nullif(trim(coalesce(p_guardian_phone, '')), ''),
    guardian_email = nullif(trim(coalesce(p_guardian_email, '')), ''),
    previous_school = nullif(trim(coalesce(p_previous_school, '')), ''),
    programme_choice = trim(p_programme_choice),
    academic_results = coalesce(p_academic_results, '{}'::jsonb),
    house = v_house,
    admission_year = coalesce(p_admission_year, admission_year),
    updated_at = now()
  where id = p_application_id
  returning * into application_row;

  if application_row.student_user_id is not null then
    update public.student_profiles
    set
      full_name = application_row.applicant_name,
      initials = upper(left(trim(application_row.applicant_name), 1)),
      programme = application_row.programme_choice,
      gender = application_row.gender,
      hometown = application_row.home_address,
      date_of_birth = application_row.date_of_birth,
      student_phone = application_row.applicant_phone,
      guardian_name = application_row.guardian_name,
      guardian_phone = application_row.guardian_phone,
      contact_email = coalesce(application_row.applicant_email, application_row.guardian_email),
      house = application_row.house
    where user_id = application_row.student_user_id;
  end if;

  return application_row;
end;
$$;

revoke all on function public.admin_update_admission_application(uuid, uuid, text, date, text, text, text, text, text, text, text, text, text, jsonb, text, smallint) from public, anon, authenticated;
grant execute on function public.admin_update_admission_application(uuid, uuid, text, date, text, text, text, text, text, text, text, text, text, jsonb, text, smallint) to service_role;
