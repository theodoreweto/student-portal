-- Staff profile photos and read-only HOD access to teacher profiles.
-- Additive migration: preserves all existing records.

alter table public.hods add column if not exists avatar_url text;
alter table public.teachers add column if not exists avatar_url text;

-- Staff may update only their own avatar_url (column-level grant + RLS).
drop policy if exists "HODs can update own avatar" on public.hods;
create policy "HODs can update own avatar"
  on public.hods for update to authenticated
  using (user_id = (select auth.uid()) and is_active = true and deleted_at is null)
  with check (user_id = (select auth.uid()) and is_active = true and deleted_at is null);
grant update (avatar_url) on public.hods to authenticated;

drop policy if exists "Teachers can update own avatar" on public.teachers;
create policy "Teachers can update own avatar"
  on public.teachers for update to authenticated
  using (user_id = (select auth.uid()) and is_active = true)
  with check (user_id = (select auth.uid()) and is_active = true);
grant update (avatar_url) on public.teachers to authenticated;
