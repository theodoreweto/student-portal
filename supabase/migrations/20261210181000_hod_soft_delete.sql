-- Allow admin to soft-delete and restore HOD accounts.
alter table public.hods
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users(id) on delete set null;

create index if not exists hods_deleted_at_idx on public.hods (deleted_at);
