-- Vimba Ops security core (Phase 2).
-- 1. Profile privilege-escalation fix (column grants + trigger on current_user + controlled definer RPCs)
-- 2. Role-aware RLS rebuilt for every tenant-owned table
-- 3. Cross-tenant relationship enforcement + tenant immutability
-- 4. Trusted append-only audit trail
-- 5. Private tenant-scoped document storage
-- Recovery: forward-only. To roll back, restore the previous policies from migrations 20260929081844..20260929084441
-- (every object created here is namespaced vimba_* / private.* or replaces an object by name and can be dropped).

-- ---------------------------------------------------------------- helpers
create or replace function private.has_any_role(variadic roles text[]) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select private.current_role())::text = any(roles), false)
$$;
create or replace function private.is_platform() returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select private.current_role())::text in ('platform_owner','super_administrator'), false)
$$;
revoke all on function private.has_any_role(text[]) from public, anon;
revoke all on function private.is_platform() from public, anon;
grant execute on function private.has_any_role(text[]) to authenticated;
grant execute on function private.is_platform() to authenticated;

-- Trusted-caller test for privileged definer functions. current_user cannot be used inside SECURITY DEFINER code
-- (it is the function owner), so rely on the verified JWT role claim, or a direct superuser session with no claim at all.
create or replace function private.is_trusted_caller() returns boolean language sql stable set search_path='' as $$
  with c as (select coalesce(nullif(current_setting('request.jwt.claim.role', true),''), (nullif(current_setting('request.jwt.claims', true),'')::jsonb)->>'role') as r)
  select coalesce((select r from c) = 'service_role', false)
      or ((select r from c) is null and session_user in ('postgres','supabase_admin'))
$$;
revoke all on function private.is_trusted_caller() from public, anon;
grant execute on function private.is_trusted_caller() to authenticated, service_role;

-- ---------------------------------------------------------------- 1. profiles
-- Direct API writers (anon/authenticated) may change nothing on profiles except their own display name.
revoke insert, update, delete on public.profiles from authenticated, anon;
grant update (full_name) on public.profiles to authenticated;

drop policy if exists profiles_update on public.profiles;
drop policy if exists profiles_update_self on public.profiles;
drop policy if exists profiles_admin on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
  using (user_id = (select auth.uid()) and (select private.current_role()) is not null)
  with check (user_id = (select auth.uid()));

-- Defence in depth: whatever the grants/policies say, no request-role (authenticated/anon) may change
-- security-sensitive columns. SECURITY DEFINER admin functions run as the function owner, so current_user differs.
create or replace function public.prevent_profile_privilege_escalation() returns trigger
language plpgsql security invoker set search_path='' as $$
declare t_tenant uuid;
begin
  if tg_op = 'INSERT' then
    if current_user in ('authenticated','anon') then
      raise exception 'Profiles can only be created by the trusted signup trigger' using errcode='42501';
    end if;
  elsif tg_op = 'UPDATE' then
    if current_user in ('authenticated','anon') and (
         new.user_id   is distinct from old.user_id
      or new.role      is distinct from old.role
      or new.status    is distinct from old.status
      or new.tenant_id is distinct from old.tenant_id
      or new.client_id is distinct from old.client_id
      or new.employee_id is distinct from old.employee_id) then
      raise exception 'Profile authorization fields can only be changed through the controlled administration functions' using errcode='42501';
    end if;
  end if;
  -- Structural consistency, enforced for every writer including trusted ones.
  if new.client_id is not null then
    select tenant_id into t_tenant from public.clients where id = new.client_id;
    if t_tenant is distinct from new.tenant_id then raise exception 'Profile client belongs to a different tenant' using errcode='23514'; end if;
  end if;
  if new.employee_id is not null then
    select tenant_id into t_tenant from public.employees where id = new.employee_id;
    if t_tenant is distinct from new.tenant_id then raise exception 'Profile employee belongs to a different tenant' using errcode='23514'; end if;
  end if;
  if new.role in ('client_administrator','client_user') and new.status = 'active' and new.client_id is null then
    raise exception 'Active client users must be linked to a client' using errcode='23514';
  end if;
  if new.role not in ('platform_owner','super_administrator') and new.status = 'active' and new.tenant_id is null then
    raise exception 'Active tenant users must belong to a tenant' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function public.prevent_profile_privilege_escalation() from public, anon, authenticated;
drop trigger if exists profiles_privilege_guard on public.profiles;
create trigger profiles_privilege_guard before insert or update on public.profiles
  for each row execute function public.prevent_profile_privilege_escalation();

-- Role-assignment authority matrix. Returns true when `actor` may assign `new_role` to a user currently holding `target_role`.
create or replace function private.can_assign_role(actor public.app_role, target_role public.app_role, new_role public.app_role) returns boolean
language sql immutable set search_path='' as $$
  select case
    when actor in ('platform_owner','super_administrator') then false  -- platform roles are granted only by service_role provisioning
    when actor = 'administrator' then
      target_role not in ('platform_owner','super_administrator') and new_role not in ('platform_owner','super_administrator')
    when actor = 'hr' then
      target_role in ('guard','site_supervisor','compliance','finance','client_user')
      and new_role in ('guard','site_supervisor','compliance','finance','client_user')
    else false end
$$;
revoke all on function private.can_assign_role(public.app_role,public.app_role,public.app_role) from public, anon;
grant execute on function private.can_assign_role(public.app_role,public.app_role,public.app_role) to authenticated;

-- Tenant-level profile administration. One entry point; every argument is validated; target row is locked.
create or replace function public.admin_update_profile(
  p_user_id uuid, p_role public.app_role default null, p_status text default null,
  p_employee_id uuid default null, p_client_id uuid default null,
  p_set_employee boolean default false, p_set_client boolean default false)
returns public.profiles language plpgsql security definer set search_path='' as $$
declare caller public.profiles; target public.profiles; res public.profiles; eff_role public.app_role;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select * into caller from public.profiles where user_id=(select auth.uid()) for share;
  if not found or caller.status <> 'active' or caller.tenant_id is null then raise exception 'Active tenant administrator required' using errcode='42501'; end if;
  if caller.role not in ('administrator','hr') then raise exception 'Not authorised to administer accounts' using errcode='42501'; end if;
  if p_user_id = caller.user_id then raise exception 'You cannot change your own role, status or links' using errcode='42501'; end if;
  select * into target from public.profiles where user_id=p_user_id for update;
  if not found or target.tenant_id is distinct from caller.tenant_id then raise exception 'Account not found in your tenant' using errcode='42501'; end if;
  eff_role := coalesce(p_role, target.role);
  if not private.can_assign_role(caller.role, target.role, eff_role) then
    raise exception 'Your role may not assign or modify this role' using errcode='42501'; end if;
  if p_status is not null and p_status not in ('active','inactive','pending','suspended','archived') then raise exception 'Invalid status' using errcode='22023'; end if;
  update public.profiles set
    role = eff_role,
    status = coalesce(p_status, status),
    employee_id = case when p_set_employee then p_employee_id else employee_id end,
    client_id   = case when p_set_client then p_client_id else client_id end
  where user_id = p_user_id returning * into res;
  return res;
end $$;
revoke all on function public.admin_update_profile(uuid,public.app_role,text,uuid,uuid,boolean,boolean) from public, anon;
grant execute on function public.admin_update_profile(uuid,public.app_role,text,uuid,uuid,boolean,boolean) to authenticated;

-- Trusted provisioning (tenant assignment, platform roles). service_role only: called from an Edge Function / operator tooling.
create or replace function public.platform_provision_profile(
  p_user_id uuid, p_tenant_id uuid, p_role public.app_role, p_status text default 'active',
  p_client_id uuid default null, p_employee_id uuid default null)
returns public.profiles language plpgsql security definer set search_path='' as $$
declare res public.profiles;
begin
  if not private.is_trusted_caller() then raise exception 'Provisioning requires the service role' using errcode='42501'; end if;
  if p_status not in ('active','inactive','pending','suspended','archived') then raise exception 'Invalid status' using errcode='22023'; end if;
  perform 1 from public.profiles where user_id=p_user_id for update;
  if not found then raise exception 'Profile does not exist' using errcode='P0002'; end if;
  update public.profiles set tenant_id=p_tenant_id, role=p_role, status=p_status, client_id=p_client_id, employee_id=p_employee_id
   where user_id=p_user_id returning * into res;
  return res;
end $$;
revoke all on function public.platform_provision_profile(uuid,uuid,public.app_role,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.platform_provision_profile(uuid,uuid,public.app_role,text,uuid,uuid) to service_role;

-- ---------------------------------------------------------------- 2. RLS rebuild
-- Remove every existing policy on tenant-owned tables (the history of overlapping policies is replaced by one explicit set).
do $$ declare r record; begin
  for r in select schemaname, tablename, policyname from pg_policies
           where schemaname='public' and tablename in ('clients','sites','posts','employees','assets','compliance_items','saved_reports',
             'attendance','incidents','patrol_routes','patrol_runs','shifts','shift_assignments','leave_types','leave_requests',
             'notifications','ai_analysis_runs','ai_insights','audit_log') loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

create or replace function pg_temp.vimba_policies(tbl text, read_expr text, write_roles text[], delete_roles text[]) returns void language plpgsql as $f$
declare wr text := (select string_agg(quote_literal(x), ',') from unnest(write_roles) x);
        dr text := (select string_agg(quote_literal(x), ',') from unnest(delete_roles) x);
        scope text := '(select private.can_access_tenant(tenant_id))';
begin
  execute format('alter table public.%I enable row level security', tbl);
  execute format('create policy %I on public.%I for select to authenticated using (%s and (%s))', tbl||'_select', tbl, scope, read_expr);
  if wr is not null then
    execute format('create policy %I on public.%I for insert to authenticated with check (%s and (select private.has_any_role(%s)))', tbl||'_insert', tbl, scope, wr);
    execute format('create policy %I on public.%I for update to authenticated using (%s and (select private.has_any_role(%s))) with check (%s and (select private.has_any_role(%s)))', tbl||'_update', tbl, scope, wr, scope, wr);
  end if;
  if dr is not null then
    execute format('create policy %I on public.%I for delete to authenticated using (%s and (select private.has_any_role(%s)))', tbl||'_delete', tbl, scope, dr);
  end if;
end $f$;

do $$
declare
  mgmt text[] := array['platform_owner','super_administrator','administrator','operations_manager','area_manager'];
  sup  text[] := array['platform_owner','super_administrator','administrator','operations_manager','area_manager','site_supervisor'];
  alli text[] := array['platform_owner','super_administrator','administrator','operations_manager','area_manager','site_supervisor','hr','finance','compliance'];
  adm  text[] := array['platform_owner','super_administrator','administrator'];
  r_int text := '(select private.is_internal())';
  guard_site text := 'exists(select 1 from public.employees e where e.id=(select private.current_employee_id()) and e.tenant_id=%I.tenant_id and e.site_id=%I.%s)';
begin
  perform pg_temp.vimba_policies('clients', r_int||' or id=(select private.current_client_id())', mgmt, adm);
  perform pg_temp.vimba_policies('sites', r_int||' or client_id=(select private.current_client_id()) or '||format(guard_site,'sites','sites','id'), mgmt, adm);
  perform pg_temp.vimba_policies('posts', r_int||' or exists(select 1 from public.sites s where s.id=posts.site_id and s.client_id=(select private.current_client_id()))', mgmt, adm);
  perform pg_temp.vimba_policies('employees', r_int||' or id=(select private.current_employee_id())', array['platform_owner','super_administrator','administrator','operations_manager','area_manager','hr'], adm);
  perform pg_temp.vimba_policies('assets', r_int, array['platform_owner','super_administrator','administrator','operations_manager','area_manager','finance'], adm);
  perform pg_temp.vimba_policies('compliance_items', r_int, array['platform_owner','super_administrator','administrator','operations_manager','hr','compliance'], array['platform_owner','super_administrator','administrator','compliance']);
  perform pg_temp.vimba_policies('saved_reports', r_int, alli, adm);
  perform pg_temp.vimba_policies('shifts', r_int||' or exists(select 1 from public.shift_assignments sa where sa.shift_id=shifts.id and sa.employee_id=(select private.current_employee_id()))', sup, adm);
  perform pg_temp.vimba_policies('shift_assignments', r_int||' or employee_id=(select private.current_employee_id())', sup, adm);
  perform pg_temp.vimba_policies('leave_types', r_int||' or (select private.has_any_role(''guard''))', array['platform_owner','super_administrator','administrator','hr'], adm);
  perform pg_temp.vimba_policies('patrol_routes', r_int||' or exists(select 1 from public.sites s where s.id=patrol_routes.site_id and (s.client_id=(select private.current_client_id()) or exists(select 1 from public.employees e where e.id=(select private.current_employee_id()) and e.site_id=s.id)))', sup, adm);
  perform pg_temp.vimba_policies('ai_analysis_runs', r_int, alli, adm);
  perform pg_temp.vimba_policies('ai_insights', r_int, alli, adm);
end $$;
-- ai_*: runs must be attributed to the caller
drop policy ai_analysis_runs_insert on public.ai_analysis_runs;
create policy ai_analysis_runs_insert on public.ai_analysis_runs for insert to authenticated
  with check ((select private.can_access_tenant(tenant_id)) and requested_by=(select auth.uid()) and (select private.is_internal()));

-- Attendance: read-only through the API. All writes go through server-side RPCs (see operational migration) so
-- timestamps and verification levels cannot be fabricated by the client.
create policy attendance_select on public.attendance for select to authenticated using (
  (select private.can_access_tenant(tenant_id)) and ((select private.is_internal()) or employee_id=(select private.current_employee_id())
    or exists(select 1 from public.employees e join public.sites s on s.id=e.site_id where e.id=attendance.employee_id and s.client_id=(select private.current_client_id()))));
create policy attendance_delete on public.attendance for delete to authenticated using ((select private.can_access_tenant(tenant_id)) and (select private.has_any_role('platform_owner','super_administrator','administrator')));
revoke insert, update on public.attendance from authenticated;

-- Incidents: guards and internal roles may report; lifecycle changes go through RPCs.
create policy incidents_select on public.incidents for select to authenticated using (
  (select private.can_access_tenant(tenant_id)) and ((select private.is_internal()) or reported_by=(select auth.uid())
    or exists(select 1 from public.sites s where s.id=incidents.site_id and s.client_id=(select private.current_client_id()))));
create policy incidents_insert on public.incidents for insert to authenticated with check (
  (select private.can_access_tenant(tenant_id)) and reported_by=(select auth.uid()) and status='open'
  and (select private.has_any_role('platform_owner','super_administrator','administrator','operations_manager','area_manager','site_supervisor','guard')));
create policy incidents_delete on public.incidents for delete to authenticated using ((select private.can_access_tenant(tenant_id)) and (select private.has_any_role('platform_owner','super_administrator','administrator')));
revoke update on public.incidents from authenticated;

-- Patrol runs: guards start their own runs; completion/review via RPC.
create policy patrol_runs_select on public.patrol_runs for select to authenticated using (
  (select private.can_access_tenant(tenant_id)) and ((select private.is_internal()) or employee_id=(select private.current_employee_id())
    or exists(select 1 from public.patrol_routes r join public.sites s on s.id=r.site_id where r.id=patrol_runs.route_id and s.client_id=(select private.current_client_id()))));
create policy patrol_runs_delete on public.patrol_runs for delete to authenticated using ((select private.can_access_tenant(tenant_id)) and (select private.has_any_role('platform_owner','super_administrator','administrator')));
revoke insert, update on public.patrol_runs from authenticated;

-- Leave: employees request for themselves (pending only); approvals by authorised reviewers.
create policy leave_requests_select on public.leave_requests for select to authenticated using (
  (select private.can_access_tenant(tenant_id)) and ((select private.is_internal()) or employee_id=(select private.current_employee_id())));
create policy leave_requests_insert on public.leave_requests for insert to authenticated with check (
  (select private.can_access_tenant(tenant_id)) and status='pending' and employee_id=(select private.current_employee_id())
  and (select private.has_any_role('guard','site_supervisor','area_manager','operations_manager','hr','administrator')));
create policy leave_requests_update on public.leave_requests for update to authenticated
  using ((select private.can_access_tenant(tenant_id)) and (select private.has_any_role('platform_owner','super_administrator','administrator','operations_manager','area_manager','site_supervisor','hr')))
  with check ((select private.can_access_tenant(tenant_id)) and (select private.has_any_role('platform_owner','super_administrator','administrator','operations_manager','area_manager','site_supervisor','hr')));
create policy leave_requests_delete on public.leave_requests for delete to authenticated using ((select private.can_access_tenant(tenant_id)) and (select private.has_any_role('platform_owner','super_administrator','administrator','hr')));

-- Notifications: recipients read their own and may only toggle read_at. Creation is server-side.
create policy notifications_select on public.notifications for select to authenticated using (
  recipient_user_id=(select auth.uid()) and tenant_id=(select private.current_tenant_id()));
create policy notifications_update on public.notifications for update to authenticated
  using (recipient_user_id=(select auth.uid()) and tenant_id=(select private.current_tenant_id()))
  with check (recipient_user_id=(select auth.uid()) and tenant_id=(select private.current_tenant_id()));
revoke insert, delete, update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Audit log: tenant administrators/compliance read their tenant; platform reads all. No API writes.
create policy audit_select on public.audit_log for select to authenticated using (
  ((tenant_id=(select private.current_tenant_id()) and (select private.has_any_role('administrator','compliance')))
   or (select private.is_platform())));
revoke insert, update, delete, truncate on public.audit_log from authenticated, anon;
-- Live grants gave API roles TRUNCATE/TRIGGER/REFERENCES on every table; PostgREST does not expose them but they are never needed.
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
do $$ begin
  if to_regprocedure('private.is_guard()') is not null then revoke all on function private.is_guard() from public, anon; grant execute on function private.is_guard() to authenticated; end if;
end $$;

-- ---------------------------------------------------------------- 3. relational integrity across tenants
create or replace function private.enforce_same_tenant() returns trigger
language plpgsql security definer set search_path='' as $$
declare i int := 0; col text; parent text; ref uuid; ptenant uuid;
begin
  while i < tg_nargs loop
    col := tg_argv[i]; parent := tg_argv[i+1]; i := i + 2;
    ref := nullif(to_jsonb(new)->>col,'')::uuid;
    if ref is null then continue; end if;
    execute format('select tenant_id from public.%I where id=$1', parent) into ptenant using ref;
    if ptenant is distinct from new.tenant_id then
      raise exception 'Cross-tenant or missing reference: %.% -> %', tg_table_name, col, parent using errcode='23503';
    end if;
  end loop;
  return new;
end $$;
revoke all on function private.enforce_same_tenant() from public, anon, authenticated;

create or replace function private.forbid_tenant_change() returns trigger language plpgsql set search_path='' as $$
begin
  if new.tenant_id is distinct from old.tenant_id then raise exception 'tenant_id is immutable' using errcode='23514'; end if;
  return new;
end $$;
revoke all on function private.forbid_tenant_change() from public, anon;

do $$
declare rel text[][] := array[
  ['sites','client_id','clients'],['posts','site_id','sites'],['employees','site_id','sites'],
  ['shifts','site_id','sites'],['shifts','post_id','posts'],
  ['shift_assignments','shift_id','shifts'],['shift_assignments','employee_id','employees'],
  ['attendance','employee_id','employees'],['incidents','site_id','sites'],
  ['patrol_routes','site_id','sites'],['patrol_runs','route_id','patrol_routes'],['patrol_runs','employee_id','employees'],
  ['leave_requests','employee_id','employees'],['leave_requests','leave_type_id','leave_types'],
  ['ai_insights','analysis_run_id','ai_analysis_runs']];
  t text; args text;
begin
  for t in select distinct rel[i][1] from generate_subscripts(rel,1) i loop
    select string_agg(quote_literal(rel[i][2])||','||quote_literal(rel[i][3]), ',') into args from generate_subscripts(rel,1) i where rel[i][1]=t;
    execute format('drop trigger if exists vimba_same_tenant on public.%I', t);
    execute format('create trigger vimba_same_tenant before insert or update on public.%I for each row execute function private.enforce_same_tenant(%s)', t, args);
  end loop;
  for t in select table_name from information_schema.columns where table_schema='public' and column_name='tenant_id'
           and table_name not in ('audit_log','tenants','profiles') and table_name in (select table_name from information_schema.tables where table_type='BASE TABLE') loop
    execute format('drop trigger if exists vimba_tenant_immutable on public.%I', t);
    execute format('create trigger vimba_tenant_immutable before update on public.%I for each row execute function private.forbid_tenant_change()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- 4. audit trail
alter table public.audit_log add column if not exists actor_role text;
alter table public.audit_log add column if not exists request_context jsonb not null default '{}'::jsonb;
alter table public.audit_log drop constraint if exists audit_log_actor_user_id_fkey;
alter table public.audit_log drop constraint if exists audit_log_tenant_id_fkey;

create or replace function private.audit_row_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare tid uuid; eid uuid; hdr jsonb; ctx jsonb;
begin
  tid := coalesce(nullif(to_jsonb(new)->>'tenant_id','')::uuid, nullif(to_jsonb(old)->>'tenant_id','')::uuid);
  eid := coalesce(nullif(to_jsonb(new)->>'id','')::uuid, nullif(to_jsonb(old)->>'id','')::uuid);
  begin hdr := nullif(current_setting('request.headers', true),'')::jsonb; exception when others then hdr := null; end;
  ctx := jsonb_build_object('db_user', session_user, 'client_ip', hdr->>'x-forwarded-for', 'user_agent', hdr->>'user-agent', 'request_id', hdr->>'x-request-id', 'txid', txid_current());
  insert into public.audit_log(tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, old_data, new_data, request_context)
  values (tid, (select auth.uid()), (select private.current_role())::text, tg_op, tg_table_name, eid,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end, case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end, ctx);
  return null;
end $$;
revoke all on function private.audit_row_change() from public, anon, authenticated;

create or replace function private.audit_log_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'audit_log is append-only' using errcode='42501'; end $$;
drop trigger if exists audit_log_no_update on public.audit_log;
create trigger audit_log_no_update before update or delete on public.audit_log for each row execute function private.audit_log_immutable();
drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate before truncate on public.audit_log for each statement execute function private.audit_log_immutable();

do $$ declare t text; begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables x on x.table_schema=c.table_schema and x.table_name=c.table_name and x.table_type='BASE TABLE'
           where c.table_schema='public' and c.column_name='tenant_id' and c.table_name not in ('audit_log','notifications','ai_insights','ai_analysis_runs') loop
    execute format('drop trigger if exists %I on public.%I', t||'_audit', t);  -- legacy duplicate (20261209104403): would double-log every change
    execute format('drop trigger if exists vimba_audit on public.%I', t);
    execute format('create trigger vimba_audit after insert or update or delete on public.%I for each row execute function private.audit_row_change()', t);
  end loop;
  drop trigger if exists profiles_audit on public.profiles;
  drop trigger if exists tenants_audit on public.tenants;
  drop trigger if exists vimba_audit on public.profiles;
  create trigger vimba_audit after insert or update or delete on public.profiles for each row execute function private.audit_row_change();
  drop trigger if exists vimba_audit on public.tenants;
  create trigger vimba_audit after insert or update or delete on public.tenants for each row execute function private.audit_row_change();
end $$;

-- ---------------------------------------------------------------- 5. private document storage
create or replace function private.storage_tenant(object_name text) returns uuid language sql immutable set search_path='' as $$
  select case when (string_to_array(object_name,'/'))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then ((string_to_array(object_name,'/'))[1])::uuid end
$$;
revoke all on function private.storage_tenant(text) from public, anon;
grant execute on function private.storage_tenant(text) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('vimba-private-documents','vimba-private-documents',false,10485760,array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists vimba_documents_select on storage.objects;
drop policy if exists vimba_documents_insert on storage.objects;
drop policy if exists vimba_documents_update on storage.objects;
drop policy if exists vimba_documents_delete on storage.objects;
create policy vimba_documents_select on storage.objects for select to authenticated using (
  bucket_id='vimba-private-documents' and (select private.can_access_tenant(private.storage_tenant(name))) and (select private.is_internal()));
create policy vimba_documents_insert on storage.objects for insert to authenticated with check (
  bucket_id='vimba-private-documents' and (select private.can_access_tenant(private.storage_tenant(name)))
  and ((select private.is_internal()) or ((select private.has_any_role('guard')) and (storage.foldername(name))[2] in ('incidents','patrols'))));
create policy vimba_documents_update on storage.objects for update to authenticated
  using (bucket_id='vimba-private-documents' and (select private.can_access_tenant(private.storage_tenant(name))) and (select private.has_any_role('platform_owner','super_administrator','administrator','hr','compliance')))
  with check (bucket_id='vimba-private-documents' and (select private.can_access_tenant(private.storage_tenant(name))) and (select private.has_any_role('platform_owner','super_administrator','administrator','hr','compliance')));
create policy vimba_documents_delete on storage.objects for delete to authenticated using (
  bucket_id='vimba-private-documents' and (select private.can_access_tenant(private.storage_tenant(name))) and (select private.has_any_role('platform_owner','super_administrator','administrator','hr','compliance')));

-- ---------------------------------------------------------------- function privileges (SECURITY DEFINER review)
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke execute on all functions in schema public from anon;
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke all on functions from anon;
