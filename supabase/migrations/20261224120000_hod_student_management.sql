-- Allow HOD-managed student profiles to retain guardian email for parent access provisioning (additive).
alter table public.student_profiles add column if not exists guardian_email text;
