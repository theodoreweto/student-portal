-- Soft-delete support for student accounts (recoverable from admin portal).
alter table public.student_profiles
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.admissions_staff (user_id) on delete set null,
  add column if not exists deleted_reason text;

create index if not exists student_profiles_deleted_at_idx
  on public.student_profiles (deleted_at)
  where deleted_at is not null;

-- Only allow students to read their own profile while not deleted.
drop policy if exists "Students can read their own profile" on public.student_profiles;
create policy "Students can read their own active profile"
  on public.student_profiles for select to authenticated
  using (user_id = (select auth.uid()) and deleted_at is null);
