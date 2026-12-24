-- Encrypted, service-role-only copy of the one-time student login password so an
-- administrator can reopen the Student access notice if the dialog was closed.
-- Plaintext passwords are never stored: values are AES-256-GCM encrypted in the
-- Edge Function using a key derived from the service-role key (never exposed to
-- browsers). Supabase Auth remains the authoritative password store.

create table if not exists public.student_access_credentials (
  user_id uuid primary key references auth.users (id) on delete cascade,
  student_id text not null,
  login_email text not null,
  encrypted_password text not null,
  issued_by uuid references auth.users (id) on delete set null,
  issued_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.student_access_credentials enable row level security;
revoke all on public.student_access_credentials from anon, authenticated;
grant select, insert, update, delete on public.student_access_credentials to service_role;
