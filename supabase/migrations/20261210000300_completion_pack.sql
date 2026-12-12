-- Completion pack: privilege-escalation fix, patrol checkpoints, documents, client error monitoring, AI reports, audit coverage.

/* ------------------------------------------------------------------ */
/* 1. Profile authorization guard (closes HR/admin self-promotion)     */
/* ------------------------------------------------------------------ */
create or replace function public.prevent_profile_privilege_escalation() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  v_uid uuid := (select auth.uid());
  v_platform boolean := (select private.has_role(array['platform_owner','super_administrator']::public.app_role[]));
begin
  if v_uid is null then return new; end if;                       -- trusted server-side/SQL-editor changes
  if new.user_id is distinct from old.user_id then raise exception 'user_id cannot be changed'; end if;
  if not v_platform then
    if new.role in ('platform_owner','super_administrator') and new.role is distinct from old.role then
      raise exception 'Only a platform owner or super administrator can grant this role';
    end if;
    if old.role in ('platform_owner','super_administrator') and new.role is distinct from old.role then
      raise exception 'Only a platform owner or super administrator can change this role';
    end if;
    if new.tenant_id is distinct from old.tenant_id and old.tenant_id is not null then
      raise exception 'Only a platform owner or super administrator can move a user between tenants';
    end if;
    if v_uid = old.user_id and (
         new.role is distinct from old.role or new.tenant_id is distinct from old.tenant_id
         or new.client_id is distinct from old.client_id or new.employee_id is distinct from old.employee_id
         or new.status is distinct from old.status) then
      raise exception 'You cannot change your own authorization fields';
    end if;
  end if;
  return new;
end$$;

/* ------------------------------------------------------------------ */
/* 2. Defence in depth: nothing in public is granted to anon           */
/* ------------------------------------------------------------------ */
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon;

/* ------------------------------------------------------------------ */
/* 3. Patrol checkpoints and scan events                               */
/* ------------------------------------------------------------------ */
create table if not exists public.patrol_checkpoints(
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  route_id uuid not null references public.patrol_routes(id) on delete cascade,
  name text not null,
  sequence integer not null default 1 check(sequence>0),
  code text not null check(char_length(code) between 3 and 64),
  status text not null default 'active' check(status in('active','inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(route_id,code)
);
create table if not exists public.patrol_checkpoint_events(
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  run_id uuid not null references public.patrol_runs(id) on delete cascade,
  checkpoint_id uuid not null references public.patrol_checkpoints(id) on delete cascade,
  scanned_by uuid references auth.users(id) on delete set null default auth.uid(),
  method text not null default 'code' check(method in('code','qr','nfc','manual')),
  latitude numeric(9,6) check(latitude between -90 and 90),
  longitude numeric(9,6) check(longitude between -180 and 180),
  note text check(char_length(note)<=500),
  scanned_at timestamptz not null default now(),
  unique(run_id,checkpoint_id)
);
create index if not exists patrol_checkpoints_tenant_idx on public.patrol_checkpoints(tenant_id);
create index if not exists patrol_checkpoints_route_idx on public.patrol_checkpoints(route_id,sequence);
create index if not exists patrol_events_tenant_idx on public.patrol_checkpoint_events(tenant_id);
create index if not exists patrol_events_run_idx on public.patrol_checkpoint_events(run_id);
create index if not exists patrol_events_checkpoint_idx on public.patrol_checkpoint_events(checkpoint_id);
create index if not exists patrol_events_scanned_by_idx on public.patrol_checkpoint_events(scanned_by);

alter table public.patrol_checkpoints enable row level security;
alter table public.patrol_checkpoint_events enable row level security;
grant select,insert,update,delete on public.patrol_checkpoints, public.patrol_checkpoint_events to authenticated;

drop policy if exists patrol_checkpoints_select on public.patrol_checkpoints;
create policy patrol_checkpoints_select on public.patrol_checkpoints for select to authenticated
  using((select private.can_access_tenant(tenant_id)) and ((select private.is_internal())
    or exists(select 1 from public.patrol_runs r where r.route_id=patrol_checkpoints.route_id and r.employee_id=(select private.current_employee_id()))));
drop policy if exists patrol_checkpoints_write on public.patrol_checkpoints;
create policy patrol_checkpoints_write on public.patrol_checkpoints for insert to authenticated
  with check((select private.can_access_tenant(tenant_id)) and (select private.has_role(array['platform_owner','super_administrator','administrator','operations_manager','area_manager','site_supervisor']::public.app_role[])));
drop policy if exists patrol_checkpoints_update on public.patrol_checkpoints;
create policy patrol_checkpoints_update on public.patrol_checkpoints for update to authenticated
  using((select private.can_access_tenant(tenant_id)) and (select private.has_role(array['platform_owner','super_administrator','administrator','operations_manager','area_manager','site_supervisor']::public.app_role[])))
  with check((select private.can_access_tenant(tenant_id)));
drop policy if exists patrol_checkpoints_delete on public.patrol_checkpoints;
create policy patrol_checkpoints_delete on public.patrol_checkpoints for delete to authenticated
  using((select private.can_access_tenant(tenant_id)) and (select private.has_role(array['platform_owner','super_administrator','administrator']::public.app_role[])));

drop policy if exists patrol_events_select on public.patrol_checkpoint_events;
create policy patrol_events_select on public.patrol_checkpoint_events for select to authenticated
  using((select private.can_access_tenant(tenant_id)) and ((select private.is_internal())
    or exists(select 1 from public.patrol_runs r where r.id=patrol_checkpoint_events.run_id and r.employee_id=(select private.current_employee_id()))));
drop policy if exists patrol_events_insert on public.patrol_checkpoint_events;
create policy patrol_events_insert on public.patrol_checkpoint_events for insert to authenticated
  with check((select private.can_access_tenant(tenant_id)) and ((select private.is_internal()) or (select private.is_guard()))
    and exists(select 1 from public.patrol_runs r where r.id=run_id and r.tenant_id=patrol_checkpoint_events.tenant_id
               and (r.employee_id=(select private.current_employee_id()) or (select private.has_role(array['platform_owner','super_administrator','administrator','operations_manager','area_manager','site_supervisor']::public.app_role[]))))
    and exists(select 1 from public.patrol_checkpoints c join public.patrol_runs r2 on r2.route_id=c.route_id where c.id=checkpoint_id and r2.id=run_id));
drop policy if exists patrol_events_delete on public.patrol_checkpoint_events;
create policy patrol_events_delete on public.patrol_checkpoint_events for delete to authenticated
  using((select private.can_access_tenant(tenant_id)) and (select private.has_role(array['platform_owner','super_administrator','administrator']::public.app_role[])));

/* ------------------------------------------------------------------ */
/* 4. Documents (files live in the private storage bucket)             */
/* ------------------------------------------------------------------ */
create table if not exists public.documents(
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  title text not null check(char_length(title) between 1 and 200),
  category text not null default 'other' check(category in('employee','compliance','contract','site','incident','other')),
  storage_path text not null unique,
  mime_type text not null check(mime_type in('application/pdf','image/jpeg','image/png','image/webp')),
  size_bytes integer not null check(size_bytes>0 and size_bytes<=10485760),
  uploaded_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check(split_part(storage_path,'/',1)=tenant_id::text)
);
create index if not exists documents_tenant_created_idx on public.documents(tenant_id,created_at desc);
create index if not exists documents_uploaded_by_idx on public.documents(uploaded_by);
alter table public.documents enable row level security;
grant select,insert,delete on public.documents to authenticated;
drop policy if exists documents_select on public.documents;
create policy documents_select on public.documents for select to authenticated
  using((select private.can_access_tenant(tenant_id)) and (select private.is_internal()) and (select private.current_role()) not in ('guard'));
drop policy if exists documents_insert on public.documents;
create policy documents_insert on public.documents for insert to authenticated
  with check((select private.can_access_tenant(tenant_id)) and (select private.has_role(array['platform_owner','super_administrator','administrator','operations_manager','area_manager','site_supervisor','hr','compliance']::public.app_role[])) and uploaded_by=(select auth.uid()));
drop policy if exists documents_delete on public.documents;
create policy documents_delete on public.documents for delete to authenticated
  using((select private.can_access_tenant(tenant_id)) and (select private.has_role(array['platform_owner','super_administrator','administrator','hr','compliance']::public.app_role[])));

/* ------------------------------------------------------------------ */
/* 5. Client error monitoring                                          */
/* ------------------------------------------------------------------ */
create table if not exists public.client_errors(
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade default private.current_tenant_id(),
  user_id uuid references auth.users(id) on delete set null default auth.uid(),
  message text not null check(char_length(message)<=1000),
  stack text check(char_length(stack)<=4000),
  url text check(char_length(url)<=500),
  user_agent text check(char_length(user_agent)<=300),
  created_at timestamptz not null default now()
);
create index if not exists client_errors_tenant_created_idx on public.client_errors(tenant_id,created_at desc);
create index if not exists client_errors_user_idx on public.client_errors(user_id);
alter table public.client_errors enable row level security;
grant select,insert,delete on public.client_errors to authenticated;
drop policy if exists client_errors_insert on public.client_errors;
create policy client_errors_insert on public.client_errors for insert to authenticated
  with check(user_id=(select auth.uid()) and (tenant_id is null or tenant_id=(select private.current_tenant_id())));
drop policy if exists client_errors_select on public.client_errors;
create policy client_errors_select on public.client_errors for select to authenticated
  using((select private.has_role(array['platform_owner','super_administrator','administrator']::public.app_role[])) and (tenant_id is null or (select private.can_access_tenant(tenant_id))));
drop policy if exists client_errors_delete on public.client_errors;
create policy client_errors_delete on public.client_errors for delete to authenticated
  using((select private.has_role(array['platform_owner','super_administrator','administrator']::public.app_role[])) and (tenant_id is null or (select private.can_access_tenant(tenant_id))));

/* ------------------------------------------------------------------ */
/* 6. AI reports share the briefing approval workflow                  */
/* ------------------------------------------------------------------ */
alter table public.ai_briefings add column if not exists kind text not null default 'briefing' check(kind in('briefing','report'));
alter table public.ai_briefings add column if not exists report_type text;
alter table public.ai_briefings add column if not exists period_start date;
alter table public.ai_briefings add column if not exists period_end date;
create index if not exists ai_briefings_kind_idx on public.ai_briefings(tenant_id,kind,created_at desc);

/* ------------------------------------------------------------------ */
/* 7. Audit + tenant-default triggers for tables created after the     */
/*    20261209 audit migration                                         */
/* ------------------------------------------------------------------ */
do $$ declare t text; begin
  foreach t in array array['ai_briefings','patrol_checkpoints','patrol_checkpoint_events','documents'] loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function private.audit_row_change()', t, t);
  end loop;
  foreach t in array array['ai_briefings','ai_copilot_messages','patrol_checkpoints','patrol_checkpoint_events','documents'] loop
    execute format('drop trigger if exists %I_set_tenant on public.%I', t, t);
    execute format('create trigger %I_set_tenant before insert on public.%I for each row execute function public.set_current_tenant()', t, t);
  end loop;
  foreach t in array array['patrol_checkpoints'] loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;
end $$;

/* ------------------------------------------------------------------ */
/* 8. Retention helper for monitoring data (call from a scheduled job) */
/* ------------------------------------------------------------------ */
create or replace function private.purge_old_client_errors(p_days integer default 30) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  delete from public.client_errors where created_at < now() - make_interval(days => p_days);
  get diagnostics n = row_count; return n;
end$$;
revoke all on function private.purge_old_client_errors(integer) from public,anon,authenticated;

/* Final sweep: tables created above inherit Supabase default grants, so revoke again and stop future re-grants. */
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke all on functions from anon;
