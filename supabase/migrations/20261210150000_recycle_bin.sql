-- Unified recycle bin and edit/delete audit log for admin, HOD, and teacher portals.
-- Deleted records are stored as full snapshots so they can be recovered or purged.

create table if not exists public.recycle_bin_items (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,
  entity_id text not null,
  display_label text not null default '',
  scope_department text,
  deleted_by uuid references auth.users (id) on delete set null,
  deleted_by_role text not null default 'admin',
  deleted_by_name text,
  deleted_reason text,
  snapshot jsonb not null,
  deleted_at timestamptz not null default now(),
  unique (entity_type, entity_id)
);

create index if not exists recycle_bin_items_deleted_at_idx
  on public.recycle_bin_items (deleted_at desc);
create index if not exists recycle_bin_items_entity_idx
  on public.recycle_bin_items (entity_type, entity_id);
create index if not exists recycle_bin_items_scope_idx
  on public.recycle_bin_items (scope_department);

alter table public.recycle_bin_items enable row level security;
revoke all on public.recycle_bin_items from anon, authenticated;
grant select, insert, update, delete on public.recycle_bin_items to service_role;

create table if not exists public.recycle_bin_audit (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,
  entity_id text not null,
  display_label text not null default '',
  action text not null check (action in ('edited', 'deleted', 'recovered', 'purged')),
  actor_user_id uuid references auth.users (id) on delete set null,
  actor_role text not null default 'admin',
  actor_name text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists recycle_bin_audit_created_at_idx
  on public.recycle_bin_audit (created_at desc);

alter table public.recycle_bin_audit enable row level security;
revoke all on public.recycle_bin_audit from anon, authenticated;
grant select, insert on public.recycle_bin_audit to service_role;
