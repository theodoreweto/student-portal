create table public.admissions_staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('principal', 'admissions')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.admission_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_name text not null,
  date_of_birth date not null,
  gender text,
  applicant_phone text,
  applicant_email text,
  home_address text,
  guardian_name text,
  guardian_phone text,
  guardian_email text,
  previous_school text,
  programme_choice text not null,
  academic_results jsonb not null default '{}'::jsonb,
  source text not null check (source in ('public', 'staff')),
  status text not null default 'submitted'
    check (status in ('submitted', 'under_review', 'accepted', 'rejected', 'enrolled')),
  admission_year smallint check (admission_year between 2000 and 9999),
  student_id text unique
    check (student_id is null or student_id ~ '^ATI-[0-9]{4}-[0-9]{4}$'),
  student_user_id uuid unique references auth.users (id) on delete set null,
  created_by uuid references public.admissions_staff (user_id) on delete set null,
  reviewed_by uuid references public.admissions_staff (user_id) on delete set null,
  decision_notes text,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  enrolled_at timestamptz
);

create table public.admission_application_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.admission_applications (id) on delete cascade,
  object_path text not null unique,
  original_filename text not null,
  content_type text not null
    check (content_type in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  uploaded_at timestamptz not null default now()
);

create table public.admission_status_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.admission_applications (id) on delete cascade,
  actor_user_id uuid references auth.users (id) on delete set null,
  previous_status text,
  new_status text not null
    check (new_status in ('submitted', 'under_review', 'accepted', 'rejected', 'enrolled')),
  note text,
  created_at timestamptz not null default now()
);

create table public.admission_id_counters (
  admission_year smallint primary key check (admission_year between 2000 and 9999),
  last_sequence integer not null default 0 check (last_sequence between 0 and 9999),
  updated_at timestamptz not null default now()
);

create table public.admission_activation_tokens (
  token_hash text primary key,
  application_id uuid not null references public.admission_applications (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index admission_applications_status_submitted_idx
  on public.admission_applications (status, submitted_at desc);
create index admission_applications_year_idx
  on public.admission_applications (admission_year, created_at desc);
create index admission_documents_application_idx
  on public.admission_application_documents (application_id);
create index admission_status_events_application_idx
  on public.admission_status_events (application_id, created_at desc);
create index admission_activation_tokens_expiry_idx
  on public.admission_activation_tokens (expires_at)
  where consumed_at is null;

alter table public.admissions_staff enable row level security;
alter table public.admission_applications enable row level security;
alter table public.admission_application_documents enable row level security;
alter table public.admission_status_events enable row level security;
alter table public.admission_id_counters enable row level security;
alter table public.admission_activation_tokens enable row level security;

create or replace function public.is_active_admissions_staff()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.admissions_staff s
    where s.user_id = (select auth.uid())
      and s.is_active
  );
$$;

revoke all on function public.is_active_admissions_staff() from public, anon;
grant execute on function public.is_active_admissions_staff() to authenticated;

create policy "Staff can read their own staff record"
  on public.admissions_staff for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Active admissions staff can read applications"
  on public.admission_applications for select to authenticated
  using ((select public.is_active_admissions_staff()));

create policy "Active admissions staff can read application documents"
  on public.admission_application_documents for select to authenticated
  using ((select public.is_active_admissions_staff()));

create policy "Active admissions staff can read application history"
  on public.admission_status_events for select to authenticated
  using ((select public.is_active_admissions_staff()));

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
  p_academic_results jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_application_id uuid;
begin
  if not exists (
    select 1
    from public.admissions_staff s
    where s.user_id = p_actor_user_id
      and s.is_active
  ) then
    raise exception 'Active admissions staff required' using errcode = '42501';
  end if;

  insert into public.admission_applications (
    applicant_name, date_of_birth, gender, applicant_phone, applicant_email,
    home_address, guardian_name, guardian_phone, guardian_email,
    previous_school, programme_choice, academic_results, source, created_by
  ) values (
    trim(p_applicant_name), p_date_of_birth, nullif(trim(p_gender), ''),
    nullif(trim(p_applicant_phone), ''), nullif(trim(p_applicant_email), ''),
    nullif(trim(p_home_address), ''), nullif(trim(p_guardian_name), ''),
    nullif(trim(p_guardian_phone), ''), nullif(trim(p_guardian_email), ''),
    nullif(trim(p_previous_school), ''), trim(p_programme_choice),
    coalesce(p_academic_results, '{}'::jsonb), 'staff', p_actor_user_id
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
  uuid, text, date, text, text, text, text, text, text, text, text, text, jsonb
) from public, anon, authenticated;

create or replace function public.set_admission_application_status(
  p_actor_user_id uuid,
  p_application_id uuid,
  p_new_status text,
  p_note text
)
returns public.admission_applications
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  application_row public.admission_applications%rowtype;
  previous_status text;
begin
  if not exists (
    select 1
    from public.admissions_staff s
    where s.user_id = p_actor_user_id
      and s.is_active
  ) then
    raise exception 'Active admissions staff required' using errcode = '42501';
  end if;

  if p_new_status not in ('under_review', 'accepted', 'rejected') then
    raise exception 'Unsupported application status' using errcode = '22023';
  end if;

  select * into application_row
  from public.admission_applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;

  previous_status := application_row.status;
  if not (
    (previous_status = 'submitted' and p_new_status in ('under_review', 'rejected'))
    or (previous_status = 'under_review' and p_new_status in ('accepted', 'rejected'))
    or (previous_status in ('accepted', 'rejected') and p_new_status = 'under_review')
  ) then
    raise exception 'Invalid application status transition' using errcode = '22023';
  end if;

  update public.admission_applications
  set status = p_new_status,
      reviewed_by = p_actor_user_id,
      decision_notes = nullif(trim(p_note), ''),
      updated_at = now()
  where id = p_application_id
  returning * into application_row;

  insert into public.admission_status_events (
    application_id, actor_user_id, previous_status, new_status, note
  ) values (
    p_application_id, p_actor_user_id, previous_status, p_new_status,
    nullif(trim(p_note), '')
  );

  return application_row;
end;
$$;

revoke all on function public.set_admission_application_status(
  uuid, uuid, text, text
) from public, anon, authenticated;

create or replace function public.allocate_student_id_for_application(
  p_actor_user_id uuid,
  p_application_id uuid,
  p_admission_year smallint
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  application_row public.admission_applications%rowtype;
  sequence_number integer;
  assigned_student_id text;
begin
  if not exists (
    select 1
    from public.admissions_staff s
    where s.user_id = p_actor_user_id
      and s.is_active
  ) then
    raise exception 'Active admissions staff required' using errcode = '42501';
  end if;

  if p_admission_year < 2000 or p_admission_year > 9999 then
    raise exception 'Invalid admission year' using errcode = '22023';
  end if;

  select * into application_row
  from public.admission_applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;
  if application_row.status <> 'accepted' then
    raise exception 'Only accepted applications can receive a Student ID' using errcode = '22023';
  end if;
  if application_row.student_id is not null then
    if application_row.admission_year = p_admission_year then
      return application_row.student_id;
    end if;
    raise exception 'A Student ID has already been assigned for another admission year' using errcode = '22023';
  end if;

  loop
    insert into public.admission_id_counters (admission_year, last_sequence)
    values (p_admission_year, 1)
    on conflict (admission_year) do update
      set last_sequence = admission_id_counters.last_sequence + 1,
          updated_at = now()
      where public.admission_id_counters.last_sequence < 9999
    returning last_sequence into sequence_number;

    if not found then
      raise exception 'Student ID sequence exhausted for this admission year' using errcode = '22003';
    end if;

    assigned_student_id := 'ATI-' || p_admission_year::text || '-' ||
      lpad(sequence_number::text, 4, '0');
    exit when not exists (
      select 1
      from public.student_profiles
      where student_id = assigned_student_id
    ) and not exists (
      select 1
      from public.admission_applications
      where student_id = assigned_student_id
    );
  end loop;

  update public.admission_applications
  set admission_year = p_admission_year,
      student_id = assigned_student_id,
      updated_at = now()
  where id = p_application_id;

  insert into public.admission_status_events (
    application_id, actor_user_id, previous_status, new_status, note
  ) values (
    p_application_id, p_actor_user_id, 'accepted', 'accepted',
    'Student ID assigned: ' || assigned_student_id
  );

  return assigned_student_id;
end;
$$;

revoke all on function public.allocate_student_id_for_application(
  uuid, uuid, smallint
) from public, anon, authenticated;

revoke all on public.admissions_staff, public.admission_applications,
  public.admission_application_documents, public.admission_status_events,
  public.admission_id_counters, public.admission_activation_tokens
  from anon, authenticated;

revoke all on function public.create_staff_admission_application(
  uuid, text, date, text, text, text, text, text, text, text, text, text, jsonb
) from public, anon, authenticated;
revoke all on function public.set_admission_application_status(
  uuid, uuid, text, text
) from public, anon, authenticated;
revoke all on function public.allocate_student_id_for_application(
  uuid, uuid, smallint
) from public, anon, authenticated;
grant execute on function public.create_staff_admission_application(
  uuid, text, date, text, text, text, text, text, text, text, text, text, jsonb
) to service_role;
grant execute on function public.set_admission_application_status(
  uuid, uuid, text, text
) to service_role;
grant execute on function public.allocate_student_id_for_application(
  uuid, uuid, smallint
) to service_role;

grant select on public.admissions_staff to authenticated;
grant select on public.admission_applications,
  public.admission_application_documents, public.admission_status_events
  to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'admission-documents',
  'admission-documents',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do nothing;
