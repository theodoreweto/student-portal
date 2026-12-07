-- Public admissions intake: application submission plus short-lived,
-- application-scoped upload tokens for the private document bucket.

create table public.admission_public_upload_tokens (
  token_hash text primary key,
  application_id uuid not null references public.admission_applications (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index admission_public_upload_tokens_expiry_idx
  on public.admission_public_upload_tokens (expires_at);

alter table public.admission_public_upload_tokens enable row level security;

-- Creates an application and its one-time upload token in a single
-- transaction. The Edge Function calls this with the service role; anonymous
-- callers never touch the tables directly.
create or replace function public.create_public_admission_application(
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
  p_token_hash text,
  p_token_expires_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_application_id uuid;
begin
  if p_applicant_name is null or length(trim(p_applicant_name)) < 2 then
    raise exception 'Applicant name required' using errcode = '22023';
  end if;
  if p_date_of_birth is null or p_date_of_birth > current_date then
    raise exception 'Valid date of birth required' using errcode = '22023';
  end if;
  if p_programme_choice is null or length(trim(p_programme_choice)) < 1 then
    raise exception 'Programme required' using errcode = '22023';
  end if;
  if p_token_hash is null or length(p_token_hash) < 32 then
    raise exception 'Upload token required' using errcode = '22023';
  end if;
  if p_token_expires_at is null or p_token_expires_at <= now() then
    raise exception 'Upload token expiry must be in the future' using errcode = '22023';
  end if;

  insert into public.admission_applications (
    applicant_name, date_of_birth, gender, applicant_phone, applicant_email,
    home_address, guardian_name, guardian_phone, guardian_email,
    previous_school, programme_choice, academic_results, source
  ) values (
    trim(p_applicant_name), p_date_of_birth, nullif(trim(p_gender), ''),
    nullif(trim(p_applicant_phone), ''), nullif(trim(p_applicant_email), ''),
    nullif(trim(p_home_address), ''), nullif(trim(p_guardian_name), ''),
    nullif(trim(p_guardian_phone), ''), nullif(trim(p_guardian_email), ''),
    nullif(trim(p_previous_school), ''), trim(p_programme_choice),
    coalesce(p_academic_results, '{}'::jsonb), 'public'
  )
  returning id into new_application_id;

  insert into public.admission_public_upload_tokens (
    token_hash, application_id, expires_at
  ) values (
    p_token_hash, new_application_id, p_token_expires_at
  );

  insert into public.admission_status_events (
    application_id, actor_user_id, previous_status, new_status, note
  ) values (
    new_application_id, null, null, 'submitted', 'Application submitted online'
  );

  return new_application_id;
end;
$$;

revoke all on function public.create_public_admission_application(
  text, date, text, text, text, text, text, text, text, text, text, jsonb, text, timestamptz
) from public, anon, authenticated;
grant execute on function public.create_public_admission_application(
  text, date, text, text, text, text, text, text, text, text, text, jsonb, text, timestamptz
) to service_role;

revoke all on public.admission_public_upload_tokens from anon, authenticated;
grant all on public.admission_public_upload_tokens to service_role;

-- Housekeeping: remove expired tokens. Safe to run at any time.
create or replace function public.prune_expired_admission_upload_tokens()
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  delete from public.admission_public_upload_tokens
  where expires_at < now() - interval '1 day';
$$;

revoke all on function public.prune_expired_admission_upload_tokens()
  from public, anon, authenticated;
grant execute on function public.prune_expired_admission_upload_tokens()
  to service_role;
