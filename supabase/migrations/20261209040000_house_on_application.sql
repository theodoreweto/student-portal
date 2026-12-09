-- Store house on application for easier enrollment.
alter table public.admission_applications
  add column if not exists house text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'admission_applications_house_check'
  ) then
    alter table public.admission_applications
      add constraint admission_applications_house_check
      check (house is null or house in ('Axorlu', 'Gbordzor', 'Wenya', 'Tamakloe'));
  end if;
end $$;

create or replace function public.create_staff_admission_application(
  p_actor_user_id uuid,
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
  p_house text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_application_id uuid;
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

  insert into public.admission_applications (
    applicant_name, date_of_birth, gender, applicant_phone, applicant_email,
    home_address, guardian_name, guardian_phone, guardian_email,
    previous_school, programme_choice, academic_results, source, created_by, house
  ) values (
    trim(p_applicant_name), p_date_of_birth, nullif(trim(p_gender), ''),
    nullif(trim(p_applicant_phone), ''), nullif(trim(p_applicant_email), ''),
    nullif(trim(p_home_address), ''), nullif(trim(p_guardian_name), ''),
    nullif(trim(p_guardian_phone), ''), nullif(trim(p_guardian_email), ''),
    nullif(trim(p_previous_school), ''), trim(p_programme_choice),
    coalesce(p_academic_results, '{}'::jsonb), 'staff', p_actor_user_id, v_house
  )
  returning id into new_application_id;

  insert into public.admission_status_events (
    application_id, actor_user_id, previous_status, new_status, note
  ) values (
    new_application_id, p_actor_user_id, null, 'submitted', 'Application recorded by admissions staff'
  );

  return new_application_id;
end;
$$;

revoke all on function public.create_staff_admission_application(
  uuid, text, date, text, text, text, text, text, text, text, text, text, jsonb, text
) from public, anon, authenticated;
grant execute on function public.create_staff_admission_application(
  uuid, text, date, text, text, text, text, text, text, text, text, text, jsonb, text
) to service_role;
