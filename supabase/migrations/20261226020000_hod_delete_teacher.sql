-- Allow HODs to delete (soft-delete) teachers in their department.
-- Additive migration: preserves all existing teacher records and history.

alter table public.teachers add column if not exists deleted_at timestamptz;
alter table public.teachers add column if not exists deleted_by uuid references auth.users(id) on delete set null;

create index if not exists teachers_deleted_at_idx on public.teachers (deleted_at);
