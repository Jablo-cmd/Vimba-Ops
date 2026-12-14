-- Vimba Ops operations foundation: schema for the seven V1 modules.
-- Additive only (add column if not exists / create table if not exists). No existing data is rewritten.

-- ------------------------------------------------------------ tenant configuration (all business rules are configurable, none hard-coded)
alter table public.tenants add column if not exists timezone text not null default 'Africa/Johannesburg';
alter table public.tenants add column if not exists min_rest_hours numeric(4,1) not null default 8 check (min_rest_hours >= 0);
alter table public.tenants add column if not exists late_grace_minutes integer not null default 10 check (late_grace_minutes >= 0);
alter table public.tenants add column if not exists weekly_overtime_threshold_hours numeric(5,1) not null default 45 check (weekly_overtime_threshold_hours > 0);
alter table public.tenants add column if not exists compliance_warning_days integer not null default 30 check (compliance_warning_days >= 0);
alter table public.tenants add column if not exists clock_in_early_minutes integer not null default 60 check (clock_in_early_minutes between 0 and 720);
alter table public.tenants add column if not exists geofence_default_radius_m integer not null default 150 check (geofence_default_radius_m between 10 and 5000);

create table if not exists public.tenant_counters(
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  counter_key text not null, value bigint not null default 0,
  primary key (tenant_id, counter_key));
alter table public.tenant_counters enable row level security;  -- no policies: definer functions only
revoke all on public.tenant_counters from authenticated, anon;

-- ------------------------------------------------------------ module 1: clients, contacts, contracts, sites, posts
alter table public.clients add column if not exists billing_email text;
alter table public.clients add column if not exists phone text;
alter table public.clients add column if not exists address text;
alter table public.clients add column if not exists notes text;
alter table public.clients drop constraint if exists clients_status_check;
alter table public.clients add constraint clients_status_check check (status in ('active','inactive','pending','suspended','archived')) not valid;
create unique index if not exists clients_tenant_account_uidx on public.clients(tenant_id, account_number) where account_number is not null;

create table if not exists public.client_contacts(
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
  client_id uuid not null references public.clients(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200), title text, email text, phone text,
  is_primary boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index if not exists client_contacts_client_idx on public.client_contacts(client_id);
create index if not exists client_contacts_tenant_idx on public.client_contacts(tenant_id);

create table if not exists public.contracts(
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
  client_id uuid not null references public.clients(id) on delete restrict,
  contract_number text not null, start_date date not null, end_date date,
  status text not null default 'active' check (status in ('draft','active','suspended','expired','terminated')),
  -- contractual service targets used by SLA calculations (null = no contractual target configured)
  sla_incident_response_minutes integer check (sla_incident_response_minutes > 0),
  sla_incident_resolution_hours integer check (sla_incident_resolution_hours > 0),
  sla_attendance_target_pct numeric(5,2) check (sla_attendance_target_pct between 0 and 100),
  billing_terms text, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, contract_number), check (end_date is null or end_date >= start_date));
create index if not exists contracts_client_idx on public.contracts(client_id);
create index if not exists contracts_tenant_idx on public.contracts(tenant_id);

alter table public.sites add column if not exists contract_id uuid references public.contracts(id) on delete set null;
alter table public.sites add column if not exists address_line text;
alter table public.sites add column if not exists province text;
alter table public.sites add column if not exists postal_code text;
alter table public.sites add column if not exists latitude numeric(9,6) check (latitude between -90 and 90);
alter table public.sites add column if not exists longitude numeric(9,6) check (longitude between -180 and 180);
alter table public.sites add column if not exists geofence_radius_m integer check (geofence_radius_m between 10 and 5000);
alter table public.sites add column if not exists site_manager text;
alter table public.sites add column if not exists instructions text;
alter table public.sites add column if not exists risk_notes text;
create index if not exists sites_contract_idx on public.sites(contract_id);

alter table public.posts add column if not exists post_type text not null default 'guard';
alter table public.posts add column if not exists required_staff integer not null default 1 check (required_staff > 0);
alter table public.posts add column if not exists required_qualifications text[] not null default '{}';
alter table public.posts add column if not exists instructions text;

-- ------------------------------------------------------------ module 2: workforce
alter table public.employees add column if not exists email text;
alter table public.employees add column if not exists phone text;
alter table public.employees add column if not exists department text;
alter table public.employees add column if not exists hire_date date;
alter table public.employees add column if not exists termination_date date;
alter table public.employees add column if not exists termination_reason text;
alter table public.employees add column if not exists onboarding_status text not null default 'complete' check (onboarding_status in ('in_progress','complete','offboarding','offboarded'));
alter table public.employees add column if not exists notes text;

-- Next of kin and other restricted personal data live apart from the general employee row (data minimisation + tighter RLS).
create table if not exists public.employee_next_of_kin(
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete cascade,
  full_name text not null, relationship text not null, phone text not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (employee_id, full_name));
create index if not exists employee_nok_employee_idx on public.employee_next_of_kin(employee_id);
create index if not exists employee_nok_tenant_idx on public.employee_next_of_kin(tenant_id);

create table if not exists public.employment_history(
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete cascade,
  event_type text not null check (event_type in ('hired','rank_change','site_transfer','status_change','training','disciplinary_note','terminated','rehired')),
  effective_date date not null default current_date, details jsonb not null default '{}'::jsonb,
  recorded_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now());
create index if not exists employment_history_employee_idx on public.employment_history(employee_id, effective_date desc);
create index if not exists employment_history_tenant_idx on public.employment_history(tenant_id);

-- ------------------------------------------------------------ module 3: rostering
alter table public.shifts add column if not exists cancellation_reason text;
alter table public.shifts add column if not exists cancelled_at timestamptz;
alter table public.shifts add column if not exists recurrence_group uuid;
alter table public.shifts add column if not exists notes text;
alter table public.shifts drop constraint if exists shifts_status_check;
alter table public.shifts add constraint shifts_status_check check (status in ('planned','active','completed','cancelled','filled')) not valid;
create unique index if not exists shifts_recurrence_uidx on public.shifts(tenant_id, site_id, coalesce(post_id,'00000000-0000-0000-0000-000000000000'::uuid), starts_at) where recurrence_group is not null;
alter table public.shift_assignments add column if not exists assignment_status text not null default 'assigned' check (assignment_status in ('assigned','replaced','cancelled'));
alter table public.shift_assignments add column if not exists assigned_by uuid references auth.users(id) on delete set null;
alter table public.shift_assignments add column if not exists replaced_by_assignment_id uuid;
alter table public.shift_assignments add column if not exists change_reason text;
create index if not exists shift_assignments_shift_idx on public.shift_assignments(shift_id);

alter table public.leave_requests add column if not exists reason text;
alter table public.leave_requests add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
alter table public.leave_requests add column if not exists reviewed_at timestamptz;
alter table public.leave_requests add column if not exists review_notes text;
alter table public.leave_requests drop constraint if exists leave_requests_status_check;
alter table public.leave_requests add constraint leave_requests_status_check check (status in ('pending','approved','rejected','cancelled')) not valid;

-- ------------------------------------------------------------ module 4: attendance (server-recorded; verification level is explicit)
alter table public.attendance drop constraint if exists attendance_employee_id_attendance_date_key;
alter table public.attendance add column if not exists shift_id uuid references public.shifts(id) on delete set null;
alter table public.attendance add column if not exists clock_in_lat numeric(9,6);
alter table public.attendance add column if not exists clock_in_lng numeric(9,6);
alter table public.attendance add column if not exists clock_in_accuracy_m numeric(8,1);
alter table public.attendance add column if not exists clock_in_distance_m numeric(10,1);
alter table public.attendance add column if not exists clock_out_lat numeric(9,6);
alter table public.attendance add column if not exists clock_out_lng numeric(9,6);
alter table public.attendance add column if not exists clock_out_distance_m numeric(10,1);
alter table public.attendance add column if not exists verification_level text not null default 'self_reported'
  check (verification_level in ('self_reported','gps_assisted','supervisor_verified'));
alter table public.attendance add column if not exists late_minutes integer not null default 0 check (late_minutes >= 0);
alter table public.attendance add column if not exists supervisor_verified_by uuid references auth.users(id) on delete set null;
alter table public.attendance add column if not exists supervisor_verified_at timestamptz;
alter table public.attendance add column if not exists corrected_by uuid references auth.users(id) on delete set null;
alter table public.attendance add column if not exists corrected_at timestamptz;
alter table public.attendance add column if not exists correction_reason text;
alter table public.attendance add column if not exists original_clock_in timestamptz;
alter table public.attendance add column if not exists original_clock_out timestamptz;
alter table public.attendance drop constraint if exists attendance_status_check;
alter table public.attendance add constraint attendance_status_check check (status in ('scheduled','on_duty','off_duty','late','early_departure','absent','missed_shift')) not valid;
alter table public.attendance add constraint attendance_times_check check (clock_out is null or clock_in is null or clock_out >= clock_in) not valid;
create unique index if not exists attendance_shift_employee_uidx on public.attendance(shift_id, employee_id) where shift_id is not null;
create unique index if not exists attendance_one_open_per_employee_uidx on public.attendance(employee_id) where clock_in is not null and clock_out is null;
create index if not exists attendance_shift_idx on public.attendance(shift_id);
create index if not exists attendance_employee_date_idx on public.attendance(employee_id, attendance_date desc);

-- ------------------------------------------------------------ module 5: patrols
alter table public.patrol_routes add column if not exists description text;
alter table public.patrol_runs alter column status set default 'scheduled';
alter table public.patrol_runs add column if not exists scheduled_for timestamptz;
alter table public.patrol_runs add column if not exists due_at timestamptz;
alter table public.patrol_runs add column if not exists assigned_by uuid references auth.users(id) on delete set null;
alter table public.patrol_runs add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
alter table public.patrol_runs add column if not exists reviewed_at timestamptz;
alter table public.patrol_runs add column if not exists review_notes text;
alter table public.patrol_runs add column if not exists missed_checkpoints integer;
alter table public.patrol_runs drop constraint if exists patrol_runs_status_check;
alter table public.patrol_runs add constraint patrol_runs_status_check check (status in ('scheduled','in_progress','completed','completed_with_exceptions','abandoned','cancelled')) not valid;

-- Evolve the legacy (untracked, live) patrol checkpoint shapes in place. Refuses to touch non-empty legacy tables.
do $evolve$
begin
  if to_regclass('public.patrol_checkpoints') is not null
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='patrol_checkpoints' and column_name='sequence') then
    if exists (select 1 from public.patrol_checkpoints) or exists (select 1 from public.patrol_checkpoint_events) then
      raise exception 'legacy patrol_checkpoints/patrol_checkpoint_events contain rows; migrate data manually before applying this migration';
    end if;
    alter table public.patrol_checkpoints rename column "sequence" to sequence_no;
    alter table public.patrol_checkpoints alter column code drop not null;
    alter table public.patrol_checkpoints
      add column verification_type text not null default 'gps' check (verification_type in ('gps','qr')),
      add column latitude numeric(9,6) check (latitude between -90 and 90),
      add column longitude numeric(9,6) check (longitude between -180 and 180),
      add column radius_m integer not null default 50 check (radius_m between 5 and 1000),
      add column qr_secret_hash text,
      add column expected_offset_minutes integer check (expected_offset_minutes >= 0),
      add column grace_minutes integer not null default 10 check (grace_minutes >= 0),
      add column mandatory boolean not null default true,
      add constraint patrol_checkpoints_route_seq_uniq unique (route_id, sequence_no) deferrable initially deferred,
      add constraint patrol_checkpoints_gps_needs_coords check (verification_type <> 'gps' or (latitude is not null and longitude is not null)),
      add constraint patrol_checkpoints_qr_needs_hash check (verification_type <> 'qr' or qr_secret_hash is not null);
    alter table public.patrol_checkpoint_events drop constraint if exists patrol_checkpoint_events_run_id_checkpoint_id_key;
    alter table public.patrol_checkpoint_events drop constraint if exists patrol_checkpoint_events_method_check;
    alter table public.patrol_checkpoint_events
      add column client_event_id uuid not null default gen_random_uuid(),
      add column observed_at timestamptz not null default now(),
      add column received_at timestamptz not null default now(),
      add column verification_method text not null default 'manual' check (verification_method in ('gps','qr','manual')),
      add column verified boolean not null default false,
      add column accuracy_m numeric(8,1), add column distance_m numeric(10,1),
      add column evidence_path text, add column exception_reason text,
      add column created_at timestamptz not null default now(),
      add constraint patrol_events_client_event_uniq unique (tenant_id, client_event_id);
    alter table public.patrol_checkpoint_events alter column client_event_id drop default;
  end if;
end $evolve$;

create table if not exists public.patrol_checkpoints(
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
  route_id uuid not null references public.patrol_routes(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200), sequence_no integer not null check (sequence_no > 0),
  verification_type text not null default 'gps' check (verification_type in ('gps','qr')),
  latitude numeric(9,6) check (latitude between -90 and 90), longitude numeric(9,6) check (longitude between -180 and 180),
  radius_m integer not null default 50 check (radius_m between 5 and 1000),
  qr_secret_hash text,  -- sha256 hex of the printed QR token; the token itself is never stored
  expected_offset_minutes integer check (expected_offset_minutes >= 0), grace_minutes integer not null default 10 check (grace_minutes >= 0),
  mandatory boolean not null default true, status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (route_id, sequence_no) deferrable initially deferred,
  check (verification_type <> 'gps' or (latitude is not null and longitude is not null)),
  check (verification_type <> 'qr' or qr_secret_hash is not null));
create index if not exists patrol_checkpoints_route_idx on public.patrol_checkpoints(route_id);
create index if not exists patrol_checkpoints_tenant_idx on public.patrol_checkpoints(tenant_id);

create table if not exists public.patrol_checkpoint_events(
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
  run_id uuid not null references public.patrol_runs(id) on delete cascade,
  checkpoint_id uuid not null references public.patrol_checkpoints(id) on delete restrict,
  client_event_id uuid not null,              -- generated on the device; makes offline replay idempotent
  observed_at timestamptz not null,           -- device clock (advisory only)
  received_at timestamptz not null default now(),  -- server clock (authoritative)
  verification_method text not null check (verification_method in ('gps','qr','manual')),
  verified boolean not null default false,
  latitude numeric(9,6), longitude numeric(9,6), accuracy_m numeric(8,1), distance_m numeric(10,1),
  evidence_path text, exception_reason text,
  created_at timestamptz not null default now(),
  unique (tenant_id, client_event_id));
create index if not exists patrol_events_run_idx on public.patrol_checkpoint_events(run_id);
create index if not exists patrol_events_checkpoint_idx on public.patrol_checkpoint_events(checkpoint_id);
create index if not exists patrol_events_tenant_idx on public.patrol_checkpoint_events(tenant_id);

-- ------------------------------------------------------------ module 6: incidents + occurrence book
alter table public.incidents add column if not exists reference_no text;
alter table public.incidents add column if not exists category text not null default 'general';
alter table public.incidents add column if not exists post_id uuid references public.posts(id) on delete set null;
alter table public.incidents add column if not exists assigned_to uuid references auth.users(id) on delete set null;
alter table public.incidents add column if not exists witnesses jsonb not null default '[]'::jsonb;
alter table public.incidents add column if not exists people_involved jsonb not null default '[]'::jsonb;
alter table public.incidents add column if not exists evidence_paths text[] not null default '{}';
alter table public.incidents add column if not exists actions_taken text;
alter table public.incidents add column if not exists supervisor_review text;
alter table public.incidents add column if not exists escalated_at timestamptz;
alter table public.incidents add column if not exists first_response_at timestamptz;
alter table public.incidents add column if not exists resolved_at timestamptz;
alter table public.incidents add column if not exists resolution text;
alter table public.incidents add column if not exists closed_at timestamptz;
alter table public.incidents add column if not exists closed_by uuid references auth.users(id) on delete set null;
alter table public.incidents drop constraint if exists incidents_status_check;
alter table public.incidents add constraint incidents_status_check check (status in ('open','under_review','escalated','resolved','closed')) not valid;
create unique index if not exists incidents_reference_uidx on public.incidents(tenant_id, reference_no) where reference_no is not null;
create index if not exists incidents_post_idx on public.incidents(post_id);
create index if not exists incidents_assigned_idx on public.incidents(assigned_to);

create table if not exists public.incident_events(
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
  incident_id uuid not null references public.incidents(id) on delete cascade,
  event_type text not null check (event_type in ('reported','status_change','assignment','investigation_note','corrective_action','escalation','review','evidence_added')),
  from_status text, to_status text, note text, actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now());
create index if not exists incident_events_incident_idx on public.incident_events(incident_id, created_at);
create index if not exists incident_events_tenant_idx on public.incident_events(tenant_id);

create table if not exists public.occurrence_book_entries(
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
  site_id uuid not null references public.sites(id) on delete restrict,
  post_id uuid references public.posts(id) on delete set null,
  entry_no bigint not null, occurred_at timestamptz not null default now(),
  category text not null default 'general', body text not null check (length(btrim(body)) between 1 and 5000),
  incident_id uuid references public.incidents(id) on delete set null,
  corrects_entry_id uuid references public.occurrence_book_entries(id) on delete restrict,
  entered_by uuid not null references auth.users(id) on delete restrict,
  prev_hash text, entry_hash text not null,
  created_at timestamptz not null default now(),
  unique (site_id, entry_no));
create index if not exists ob_site_idx on public.occurrence_book_entries(site_id, entry_no);
create index if not exists ob_tenant_idx on public.occurrence_book_entries(tenant_id);

-- ------------------------------------------------------------ module 7: compliance
create table if not exists public.compliance_requirements(
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 200), document_type text not null,
  applies_to text not null check (applies_to in ('employee','site')),
  client_id uuid references public.clients(id) on delete cascade,   -- optional narrowing: requirement applies only to this client's sites
  site_id uuid references public.sites(id) on delete cascade,
  mandatory boolean not null default true, warning_days integer check (warning_days >= 0), validity_months integer check (validity_months > 0),
  description text, status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, name));
create index if not exists compliance_req_tenant_idx on public.compliance_requirements(tenant_id);

alter table public.compliance_items add column if not exists employee_id uuid references public.employees(id) on delete cascade;
alter table public.compliance_items add column if not exists site_id uuid references public.sites(id) on delete cascade;
alter table public.compliance_items add column if not exists requirement_id uuid references public.compliance_requirements(id) on delete set null;
alter table public.compliance_items add column if not exists document_number text;
alter table public.compliance_items add column if not exists issue_date date;
alter table public.compliance_items add column if not exists storage_path text;
alter table public.compliance_items add column if not exists verification_status text not null default 'pending' check (verification_status in ('pending','verified','rejected'));
alter table public.compliance_items add column if not exists verified_by uuid references auth.users(id) on delete set null;
alter table public.compliance_items add column if not exists verified_at timestamptz;
alter table public.compliance_items add column if not exists responsible_user_id uuid references auth.users(id) on delete set null;
alter table public.compliance_items add column if not exists superseded_by uuid references public.compliance_items(id) on delete set null;
alter table public.compliance_items add column if not exists notes text;
alter table public.compliance_items drop constraint if exists compliance_items_subject_check;
alter table public.compliance_items add constraint compliance_items_subject_check check (not (employee_id is not null and site_id is not null)) not valid;
alter table public.compliance_items add constraint compliance_items_dates_check check (expiry_date is null or issue_date is null or expiry_date >= issue_date) not valid;
create index if not exists compliance_employee_idx on public.compliance_items(employee_id);
create index if not exists compliance_site_idx on public.compliance_items(site_id);
create index if not exists compliance_requirement_idx on public.compliance_items(requirement_id);

-- ------------------------------------------------------------ notifications (event-driven, tenant scoped)
alter table public.notifications add column if not exists type text not null default 'general';
alter table public.notifications add column if not exists severity text not null default 'info' check (severity in ('info','warning','critical'));
alter table public.notifications add column if not exists entity_type text;
alter table public.notifications add column if not exists entity_id uuid;
create index if not exists notifications_unread_idx on public.notifications(recipient_user_id) where read_at is null;
create unique index if not exists notifications_dedupe_uidx on public.notifications(recipient_user_id, type, entity_id) where type = 'compliance_expiry' and read_at is null;

-- ------------------------------------------------------------ RLS for the new tables
create or replace function pg_temp.vimba_policies(tbl text, read_expr text, write_roles text[], delete_roles text[]) returns void language plpgsql as $f$
declare wr text := (select string_agg(quote_literal(x), ',') from unnest(write_roles) x);
        dr text := (select string_agg(quote_literal(x), ',') from unnest(delete_roles) x);
        scope text := '(select private.can_access_tenant(tenant_id))';
begin
  execute format('alter table public.%I enable row level security', tbl);
  execute format('drop policy if exists %I on public.%I', tbl||'_select', tbl);
  execute format('create policy %I on public.%I for select to authenticated using (%s and (%s))', tbl||'_select', tbl, scope, read_expr);
  if wr is not null then
    execute format('drop policy if exists %I on public.%I', tbl||'_insert', tbl);
    execute format('drop policy if exists %I on public.%I', tbl||'_update', tbl);
    execute format('create policy %I on public.%I for insert to authenticated with check (%s and (select private.has_any_role(%s)))', tbl||'_insert', tbl, scope, wr);
    execute format('create policy %I on public.%I for update to authenticated using (%s and (select private.has_any_role(%s))) with check (%s and (select private.has_any_role(%s)))', tbl||'_update', tbl, scope, wr, scope, wr);
  end if;
  if dr is not null then
    execute format('drop policy if exists %I on public.%I', tbl||'_delete', tbl);
    execute format('create policy %I on public.%I for delete to authenticated using (%s and (select private.has_any_role(%s)))', tbl||'_delete', tbl, scope, dr);
  end if;
end $f$;

do $$
declare
  mgmt text[] := array['platform_owner','super_administrator','administrator','operations_manager','area_manager'];
  sup  text[] := array['platform_owner','super_administrator','administrator','operations_manager','area_manager','site_supervisor'];
  adm  text[] := array['platform_owner','super_administrator','administrator'];
  hrw  text[] := array['platform_owner','super_administrator','administrator','hr'];
  r_int text := '(select private.is_internal())';
begin
  perform pg_temp.vimba_policies('client_contacts', r_int||' or client_id=(select private.current_client_id())', mgmt, adm);
  perform pg_temp.vimba_policies('contracts', r_int||' or client_id=(select private.current_client_id())', mgmt, adm);
  -- restricted HR data: HR + administrators only (not supervisors/finance/compliance); employees can read their own next-of-kin
  perform pg_temp.vimba_policies('employee_next_of_kin', '(select private.has_any_role(''platform_owner'',''super_administrator'',''administrator'',''hr'')) or employee_id=(select private.current_employee_id())', hrw, adm);
  perform pg_temp.vimba_policies('employment_history', '(select private.has_any_role(''platform_owner'',''super_administrator'',''administrator'',''hr'',''operations_manager''))', hrw, null);
  perform pg_temp.vimba_policies('patrol_checkpoints', r_int||' or exists(select 1 from public.patrol_routes r join public.employees e on e.site_id=r.site_id where r.id=patrol_checkpoints.route_id and e.id=(select private.current_employee_id()))', sup, adm);
  perform pg_temp.vimba_policies('patrol_checkpoint_events', r_int||' or exists(select 1 from public.patrol_runs pr where pr.id=patrol_checkpoint_events.run_id and pr.employee_id=(select private.current_employee_id())) or exists(select 1 from public.patrol_runs pr join public.patrol_routes r on r.id=pr.route_id join public.sites s on s.id=r.site_id where pr.id=patrol_checkpoint_events.run_id and s.client_id=(select private.current_client_id()))', null, null);
  perform pg_temp.vimba_policies('incident_events', r_int||' or exists(select 1 from public.incidents i where i.id=incident_events.incident_id and (i.reported_by=(select auth.uid()) or exists(select 1 from public.sites s where s.id=i.site_id and s.client_id=(select private.current_client_id()))))', null, null);
  perform pg_temp.vimba_policies('occurrence_book_entries', r_int||' or exists(select 1 from public.employees e where e.id=(select private.current_employee_id()) and e.site_id=occurrence_book_entries.site_id) or exists(select 1 from public.sites s where s.id=occurrence_book_entries.site_id and s.client_id=(select private.current_client_id()))', null, null);
  perform pg_temp.vimba_policies('compliance_requirements', r_int, array['platform_owner','super_administrator','administrator','compliance'], adm);
end $$;
-- Client users must not see internal investigation notes; they only see status-level history. Restrict to non-internal event types.
drop policy incident_events_select on public.incident_events;
create policy incident_events_select on public.incident_events for select to authenticated using (
  (select private.can_access_tenant(tenant_id)) and ((select private.is_internal())
   or (exists(select 1 from public.incidents i where i.id=incident_events.incident_id and i.reported_by=(select auth.uid())) and event_type in ('reported','status_change'))
   or (event_type in ('reported','status_change') and exists(select 1 from public.incidents i join public.sites s on s.id=i.site_id where i.id=incident_events.incident_id and s.client_id=(select private.current_client_id())))));
-- Evidence-bearing tables are written only by server-side functions
revoke insert, update, delete on public.patrol_checkpoint_events, public.incident_events, public.occurrence_book_entries from authenticated;
-- Occurrence Book entry creation by site staff goes through ob_add_entry(); append-only enforcement below.
create or replace function private.forbid_mutation() returns trigger language plpgsql set search_path='' as $$
begin raise exception '% is append-only', tg_table_name using errcode='42501'; end $$;
revoke all on function private.forbid_mutation() from public, anon;
do $$ declare t text; begin
  foreach t in array array['occurrence_book_entries','incident_events'] loop
    execute format('drop trigger if exists vimba_append_only on public.%I', t);
    execute format('create trigger vimba_append_only before update or delete on public.%I for each row execute function private.forbid_mutation()', t);
  end loop;
end $$;

-- updated_at, audit, tenant integrity for the new tables
do $$ declare t text; begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables x on x.table_schema=c.table_schema and x.table_name=c.table_name and x.table_type='BASE TABLE'
           where c.table_schema='public' and c.column_name='updated_at' and c.table_name in ('client_contacts','contracts','employee_next_of_kin','patrol_checkpoints','compliance_requirements') loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;
  for t in select unnest(array['client_contacts','contracts','employee_next_of_kin','employment_history','patrol_checkpoints','patrol_checkpoint_events','incident_events','occurrence_book_entries','compliance_requirements']) loop
    execute format('drop trigger if exists vimba_audit on public.%I', t);
    execute format('create trigger vimba_audit after insert or update or delete on public.%I for each row execute function private.audit_row_change()', t);
    execute format('drop trigger if exists vimba_tenant_immutable on public.%I', t);
    execute format('create trigger vimba_tenant_immutable before update on public.%I for each row execute function private.forbid_tenant_change()', t);
  end loop;
end $$;
create trigger vimba_same_tenant before insert or update on public.client_contacts for each row execute function private.enforce_same_tenant('client_id','clients');
create trigger vimba_same_tenant before insert or update on public.contracts for each row execute function private.enforce_same_tenant('client_id','clients');
create trigger vimba_same_tenant before insert or update on public.employee_next_of_kin for each row execute function private.enforce_same_tenant('employee_id','employees');
create trigger vimba_same_tenant before insert or update on public.employment_history for each row execute function private.enforce_same_tenant('employee_id','employees');
create trigger vimba_same_tenant before insert or update on public.patrol_checkpoints for each row execute function private.enforce_same_tenant('route_id','patrol_routes');
create trigger vimba_same_tenant before insert or update on public.patrol_checkpoint_events for each row execute function private.enforce_same_tenant('run_id','patrol_runs','checkpoint_id','patrol_checkpoints');
create trigger vimba_same_tenant before insert or update on public.incident_events for each row execute function private.enforce_same_tenant('incident_id','incidents');
create trigger vimba_same_tenant before insert or update on public.occurrence_book_entries for each row execute function private.enforce_same_tenant('site_id','sites','post_id','posts','incident_id','incidents');
create trigger vimba_same_tenant before insert or update on public.compliance_requirements for each row execute function private.enforce_same_tenant('client_id','clients','site_id','sites');
-- re-declare triggers whose argument lists grew with the new columns (replaces, never duplicates)
drop trigger if exists vimba_same_tenant on public.sites;
create trigger vimba_same_tenant before insert or update on public.sites for each row execute function private.enforce_same_tenant('client_id','clients','contract_id','contracts');
drop trigger if exists vimba_same_tenant on public.incidents;
create trigger vimba_same_tenant before insert or update on public.incidents for each row execute function private.enforce_same_tenant('site_id','sites','post_id','posts');
drop trigger if exists vimba_same_tenant on public.attendance;
create trigger vimba_same_tenant before insert or update on public.attendance for each row execute function private.enforce_same_tenant('employee_id','employees','shift_id','shifts');
drop trigger if exists vimba_same_tenant on public.compliance_items;
create trigger vimba_same_tenant before insert or update on public.compliance_items for each row execute function private.enforce_same_tenant('employee_id','employees','site_id','sites','requirement_id','compliance_requirements');

revoke all on all tables in schema public from anon;
