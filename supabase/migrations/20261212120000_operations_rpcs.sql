-- Vimba Ops operations layer: server-side workflows, integrity triggers and reporting views.
-- Every SECURITY DEFINER function pins search_path, authorises the caller itself and is granted only to the intended role.

-- ============================================================ shared helpers
create or replace function private.caller() returns public.profiles
language plpgsql stable security definer set search_path='' as $$
declare p public.profiles;
begin
  select * into p from public.profiles where user_id=(select auth.uid()) and status='active';
  if not found then raise exception 'Active account required' using errcode='42501'; end if;
  return p;
end $$;
create or replace function private.role_is_supervision(r public.app_role) returns boolean language sql immutable set search_path='' as $$
  select r::text in ('platform_owner','super_administrator','administrator','operations_manager','area_manager','site_supervisor') $$;
create or replace function private.role_is_mgmt(r public.app_role) returns boolean language sql immutable set search_path='' as $$
  select r::text in ('platform_owner','super_administrator','administrator','operations_manager','area_manager') $$;
create or replace function private.next_counter(p_tenant uuid, p_key text) returns bigint language plpgsql security definer set search_path='' as $$
declare v bigint;
begin
  insert into public.tenant_counters(tenant_id,counter_key,value) values (p_tenant,p_key,1)
  on conflict (tenant_id,counter_key) do update set value=public.tenant_counters.value+1 returning value into v;
  return v;
end $$;
-- Live project carries untracked notification triggers; this migration owns notifications now (avoids duplicate notifications).
drop trigger if exists incident_notify on public.incidents;
drop trigger if exists assignment_notify on public.shift_assignments;
drop trigger if exists leave_notify on public.leave_requests;

create or replace function private.haversine_m(lat1 numeric, lng1 numeric, lat2 numeric, lng2 numeric) returns numeric language sql immutable set search_path='' as $$
  select (2*6371000*asin(least(1,sqrt(power(sin(radians(lat2-lat1)/2),2)+cos(radians(lat1))*cos(radians(lat2))*power(sin(radians(lng2-lng1)/2),2)))))::numeric $$;
create or replace function private.sha256hex(v text) returns text language sql immutable set search_path='' as $$ select encode(sha256(convert_to(v,'utf8')),'hex') $$;
create or replace function private.notify_roles(p_tenant uuid, p_roles text[], p_type text, p_title text, p_message text, p_severity text, p_entity_type text, p_entity_id uuid)
returns void language sql security definer set search_path='' as $$
  insert into public.notifications(tenant_id,recipient_user_id,type,title,message,severity,entity_type,entity_id)
  select p_tenant, user_id, p_type, p_title, p_message, p_severity, p_entity_type, p_entity_id
  from public.profiles where tenant_id=p_tenant and status='active' and role::text = any(p_roles)
  on conflict do nothing $$;
create or replace function private.notify_employee(p_tenant uuid, p_employee uuid, p_type text, p_title text, p_message text, p_entity_type text, p_entity_id uuid)
returns void language sql security definer set search_path='' as $$
  insert into public.notifications(tenant_id,recipient_user_id,type,title,message,entity_type,entity_id)
  select p_tenant, user_id, p_type, p_title, p_message, p_entity_type, p_entity_id
  from public.profiles where tenant_id=p_tenant and status='active' and employee_id=p_employee $$;
revoke all on function private.caller(), private.next_counter(uuid,text), private.notify_roles(uuid,text[],text,text,text,text,text,uuid), private.notify_employee(uuid,uuid,text,text,text,text,uuid) from public, anon;
grant execute on function private.caller(), private.role_is_supervision(public.app_role), private.role_is_mgmt(public.app_role), private.haversine_m(numeric,numeric,numeric,numeric), private.sha256hex(text) to authenticated;

-- ============================================================ company onboarding (trusted)
create or replace function public.platform_create_tenant(p_name text, p_timezone text default 'Africa/Johannesburg', p_admin_user_id uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare tid uuid;
begin
  if not private.is_trusted_caller() then raise exception 'Tenant onboarding requires the service role' using errcode='42501'; end if;
  if p_name is null or length(btrim(p_name)) not between 2 and 200 then raise exception 'Invalid company name' using errcode='22023'; end if;
  if not exists (select 1 from pg_timezone_names where name=p_timezone) then raise exception 'Unknown timezone' using errcode='22023'; end if;
  insert into public.tenants(name,timezone) values (btrim(p_name),p_timezone) returning id into tid;
  if p_admin_user_id is not null then
    update public.profiles set tenant_id=tid, role='administrator', status='active', client_id=null, employee_id=null where user_id=p_admin_user_id;
    if not found then raise exception 'Administrator profile not found' using errcode='P0002'; end if;
  end if;
  return tid;
end $$;
revoke all on function public.platform_create_tenant(text,text,uuid) from public, anon, authenticated;
grant execute on function public.platform_create_tenant(text,text,uuid) to service_role;

-- ============================================================ module 2: workforce
create or replace function private.employee_history() returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid := (select auth.uid());
begin
  if tg_op='INSERT' then
    insert into public.employment_history(tenant_id,employee_id,event_type,effective_date,details,recorded_by)
    values (new.tenant_id,new.id,'hired',coalesce(new.hire_date,current_date),jsonb_build_object('rank',new.rank,'site_id',new.site_id),actor);
  else
    if new.rank is distinct from old.rank then insert into public.employment_history(tenant_id,employee_id,event_type,details,recorded_by) values (new.tenant_id,new.id,'rank_change',jsonb_build_object('from',old.rank,'to',new.rank),actor); end if;
    if new.site_id is distinct from old.site_id then insert into public.employment_history(tenant_id,employee_id,event_type,details,recorded_by) values (new.tenant_id,new.id,'site_transfer',jsonb_build_object('from',old.site_id,'to',new.site_id),actor); end if;
    if new.employment_status is distinct from old.employment_status then insert into public.employment_history(tenant_id,employee_id,event_type,details,recorded_by) values (new.tenant_id,new.id,'status_change',jsonb_build_object('from',old.employment_status,'to',new.employment_status),actor); end if;
  end if;
  return null;
end $$;
revoke all on function private.employee_history() from public, anon, authenticated;
drop trigger if exists vimba_employee_history on public.employees;
create trigger vimba_employee_history after insert or update on public.employees for each row execute function private.employee_history();

create or replace function public.employee_offboard(p_employee_id uuid, p_termination_date date, p_reason text)
returns public.employees language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); e public.employees;
begin
  if me.role::text not in ('platform_owner','super_administrator','administrator','hr') then raise exception 'Not authorised to offboard employees' using errcode='42501'; end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'A reason is required' using errcode='22023'; end if;
  select * into e from public.employees where id=p_employee_id for update;
  if not found or (e.tenant_id is distinct from me.tenant_id and me.role::text not in ('platform_owner','super_administrator')) then raise exception 'Employee not found' using errcode='42501'; end if;
  if e.id = me.employee_id then raise exception 'You cannot offboard yourself' using errcode='42501'; end if;
  update public.employees set employment_status='inactive', onboarding_status='offboarded', termination_date=coalesce(p_termination_date,current_date), termination_reason=btrim(p_reason) where id=e.id returning * into e;
  update public.profiles set status='inactive' where employee_id=e.id and role not in ('platform_owner','super_administrator');
  update public.shift_assignments sa set assignment_status='cancelled', change_reason='employee offboarded'
    from public.shifts s where s.id=sa.shift_id and sa.employee_id=e.id and sa.assignment_status='assigned' and s.starts_at > now();
  insert into public.employment_history(tenant_id,employee_id,event_type,effective_date,details,recorded_by)
    values (e.tenant_id,e.id,'terminated',e.termination_date,jsonb_build_object('reason',btrim(p_reason)),me.user_id);
  return e;
end $$;
revoke all on function public.employee_offboard(uuid,date,text) from public, anon;
grant execute on function public.employee_offboard(uuid,date,text) to authenticated;

-- ============================================================ module 3: rostering
create or replace function public.validate_shift_assignment() returns trigger
language plpgsql security definer set search_path='' as $$
declare sh public.shifts; tn public.tenants; assigned int; local_start date; local_end date;
begin
  if new.assignment_status <> 'assigned' then return new; end if;
  -- serialise competing assignments for the same employee and the same shift (race protection)
  perform pg_advisory_xact_lock(hashtextextended('emp:'||new.employee_id::text,0));
  select * into sh from public.shifts where id=new.shift_id for update;
  if sh.status='cancelled' then raise exception 'ROSTER_SHIFT_CANCELLED: cannot assign to a cancelled shift' using errcode='P0001'; end if;
  select * into tn from public.tenants where id=sh.tenant_id;
  if not exists (select 1 from public.employees where id=new.employee_id and employment_status='active') then
    raise exception 'ROSTER_EMPLOYEE_INACTIVE: employee is not active' using errcode='P0001'; end if;
  if exists (select 1 from public.shift_assignments a join public.shifts o on o.id=a.shift_id
             where a.employee_id=new.employee_id and a.id is distinct from new.id and a.assignment_status='assigned' and o.status<>'cancelled'
               and o.starts_at < sh.ends_at and o.ends_at > sh.starts_at) then
    raise exception 'ROSTER_OVERLAP: employee already has an overlapping shift' using errcode='P0001'; end if;
  if exists (select 1 from public.shift_assignments a join public.shifts o on o.id=a.shift_id
             where a.employee_id=new.employee_id and a.id is distinct from new.id and a.assignment_status='assigned' and o.status<>'cancelled'
               and o.ends_at > sh.starts_at - make_interval(mins => (tn.min_rest_hours*60)::int)
               and o.starts_at < sh.ends_at + make_interval(mins => (tn.min_rest_hours*60)::int)) then
    raise exception 'ROSTER_REST_PERIOD: assignment leaves less than % hours rest', tn.min_rest_hours using errcode='P0001'; end if;
  local_start := (sh.starts_at at time zone tn.timezone)::date; local_end := (sh.ends_at at time zone tn.timezone)::date;
  if exists (select 1 from public.leave_requests l where l.employee_id=new.employee_id and l.status='approved' and l.start_date <= local_end and l.end_date >= local_start) then
    raise exception 'ROSTER_ON_LEAVE: employee has approved leave on these dates' using errcode='P0001'; end if;
  select count(*) into assigned from public.shift_assignments a where a.shift_id=new.shift_id and a.assignment_status='assigned' and a.id is distinct from new.id;
  if assigned >= sh.required_staff then raise exception 'ROSTER_FULL: shift already has % of % required staff', assigned, sh.required_staff using errcode='P0001'; end if;
  if tg_op='INSERT' and new.assigned_by is null then new.assigned_by := (select auth.uid()); end if;
  return new;
end $$;
revoke all on function public.validate_shift_assignment() from public, anon, authenticated;

create or replace function public.shift_cancel(p_shift_id uuid, p_reason text) returns public.shifts
language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); s public.shifts; r record;
begin
  if not private.role_is_supervision(me.role) then raise exception 'Not authorised' using errcode='42501'; end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'A cancellation reason is required' using errcode='22023'; end if;
  select * into s from public.shifts where id=p_shift_id for update;
  if not found or (s.tenant_id is distinct from me.tenant_id and not private.is_platform()) then raise exception 'Shift not found' using errcode='42501'; end if;
  if s.status='cancelled' then return s; end if;
  update public.shifts set status='cancelled', cancelled_at=now(), cancellation_reason=btrim(p_reason) where id=s.id returning * into s;
  for r in select employee_id from public.shift_assignments where shift_id=s.id and assignment_status='assigned' loop
    perform private.notify_employee(s.tenant_id, r.employee_id, 'shift_cancelled', 'Shift cancelled', 'A shift starting '||to_char(s.starts_at,'YYYY-MM-DD HH24:MI')||' UTC was cancelled: '||btrim(p_reason), 'shift', s.id);
  end loop;
  update public.shift_assignments set assignment_status='cancelled', change_reason='shift cancelled' where shift_id=s.id and assignment_status='assigned';
  return s;
end $$;
revoke all on function public.shift_cancel(uuid,text) from public, anon;
grant execute on function public.shift_cancel(uuid,text) to authenticated;

create or replace function public.shift_replace_assignment(p_shift_id uuid, p_old_employee uuid, p_new_employee uuid, p_reason text) returns public.shift_assignments
language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); s public.shifts; old_a public.shift_assignments; new_a public.shift_assignments;
begin
  if not private.role_is_supervision(me.role) then raise exception 'Not authorised' using errcode='42501'; end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'A reason is required' using errcode='22023'; end if;
  select * into s from public.shifts where id=p_shift_id for update;
  if not found or (s.tenant_id is distinct from me.tenant_id and not private.is_platform()) then raise exception 'Shift not found' using errcode='42501'; end if;
  select * into old_a from public.shift_assignments where shift_id=p_shift_id and employee_id=p_old_employee and assignment_status='assigned' for update;
  if not found then raise exception 'The employee is not currently assigned to this shift' using errcode='P0002'; end if;
  update public.shift_assignments set assignment_status='replaced', change_reason=btrim(p_reason) where id=old_a.id;
  insert into public.shift_assignments(tenant_id,shift_id,employee_id,assigned_by,change_reason) values (s.tenant_id,s.id,p_new_employee,me.user_id,'relief for: '||btrim(p_reason)) returning * into new_a;
  update public.shift_assignments set replaced_by_assignment_id=new_a.id where id=old_a.id;
  perform private.notify_employee(s.tenant_id, p_new_employee, 'shift_assigned', 'Relief shift assigned', 'You have been assigned a relief shift starting '||to_char(s.starts_at,'YYYY-MM-DD HH24:MI')||' UTC', 'shift', s.id);
  return new_a;
end $$;
revoke all on function public.shift_replace_assignment(uuid,uuid,uuid,text) from public, anon;
grant execute on function public.shift_replace_assignment(uuid,uuid,uuid,text) to authenticated;

create or replace function public.shifts_generate_recurring(p_site_id uuid, p_post_id uuid, p_from date, p_to date, p_start_time time, p_duration_minutes integer, p_weekdays integer[], p_required_staff integer default 1)
returns integer language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); tz text; d date; n integer := 0; grp uuid := gen_random_uuid(); st timestamptz; c integer;
begin
  if not private.role_is_supervision(me.role) then raise exception 'Not authorised' using errcode='42501'; end if;
  if p_to < p_from or p_to - p_from > 92 then raise exception 'Date range must be between 0 and 92 days' using errcode='22023'; end if;
  if p_duration_minutes not between 15 and 1440 or p_required_staff < 1 or coalesce(array_length(p_weekdays,1),0)=0 then raise exception 'Invalid recurrence parameters' using errcode='22023'; end if;
  if exists (select 1 from unnest(p_weekdays) w where w not between 1 and 7) then raise exception 'Weekdays must be ISO 1 (Mon) to 7 (Sun)' using errcode='22023'; end if;
  if not exists (select 1 from public.sites where id=p_site_id and tenant_id=me.tenant_id) then raise exception 'Site not found' using errcode='42501'; end if;
  if p_post_id is not null and not exists (select 1 from public.posts where id=p_post_id and site_id=p_site_id and tenant_id=me.tenant_id) then raise exception 'Post does not belong to site' using errcode='42501'; end if;
  select timezone into tz from public.tenants where id=me.tenant_id;
  for d in select generate_series(p_from, p_to, interval '1 day')::date loop
    if extract(isodow from d)::int = any(p_weekdays) then
      st := (d + p_start_time) at time zone tz;  -- wall-clock in the tenant's zone (DST-safe, crosses midnight naturally)
      insert into public.shifts(tenant_id,site_id,post_id,starts_at,ends_at,required_staff,recurrence_group)
      values (me.tenant_id,p_site_id,p_post_id,st,st+make_interval(mins=>p_duration_minutes),p_required_staff,grp) on conflict do nothing;
      get diagnostics c = row_count; n := n + c;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.shifts_generate_recurring(uuid,uuid,date,date,time,integer,integer[],integer) from public, anon;
grant execute on function public.shifts_generate_recurring(uuid,uuid,date,date,time,integer,integer[],integer) to authenticated;

-- leave decisions: reviewer stamped server-side, no self-approval, employee notified
create or replace function private.leave_review() returns trigger language plpgsql security definer set search_path='' as $$
declare me public.profiles;
begin
  if new.status is distinct from old.status then
    me := private.caller();
    if me.employee_id is not null and me.employee_id = new.employee_id then raise exception 'You cannot review your own leave request' using errcode='42501'; end if;
    if old.status <> 'pending' then raise exception 'Only pending leave requests can be decided' using errcode='P0001'; end if;
    new.reviewed_by := me.user_id; new.reviewed_at := now();
    perform private.notify_employee(new.tenant_id,new.employee_id,'leave_decision','Leave request '||new.status,'Your leave request '||new.start_date||' to '||new.end_date||' was '||new.status,'leave_request',new.id);
  end if;
  return new;
end $$;
revoke all on function private.leave_review() from public, anon, authenticated;
drop trigger if exists vimba_leave_review on public.leave_requests;
create trigger vimba_leave_review before update on public.leave_requests for each row execute function private.leave_review();

-- ============================================================ module 4: attendance (server-recorded)
create or replace function public.attendance_clock_in(p_shift_id uuid default null, p_lat numeric default null, p_lng numeric default null, p_accuracy_m numeric default null)
returns public.attendance language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); tn public.tenants; sh public.shifts; st public.sites; dist numeric; radius integer;
        lvl text := 'self_reported'; late integer := 0; reasons text[] := '{}'; stat text := 'on_duty'; res public.attendance;
begin
  if me.employee_id is null or me.tenant_id is null then raise exception 'Your account is not linked to an employee record' using errcode='42501'; end if;
  if (p_lat is null) <> (p_lng is null) or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'Invalid coordinates' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('att:'||me.employee_id::text,0));
  select * into tn from public.tenants where id=me.tenant_id;
  if exists (select 1 from public.attendance where employee_id=me.employee_id and clock_in is not null and clock_out is null) then raise exception 'ATT_ALREADY_CLOCKED_IN: you are already clocked in' using errcode='P0001'; end if;
  if p_shift_id is not null then
    select s.* into sh from public.shifts s join public.shift_assignments a on a.shift_id=s.id
      where s.id=p_shift_id and a.employee_id=me.employee_id and a.assignment_status='assigned' and s.status<>'cancelled';
    if not found then raise exception 'ATT_NOT_ASSIGNED: you are not assigned to that shift' using errcode='P0001'; end if;
  else
    select s.* into sh from public.shifts s join public.shift_assignments a on a.shift_id=s.id
      where a.employee_id=me.employee_id and a.assignment_status='assigned' and s.status<>'cancelled'
        and now() between s.starts_at - make_interval(mins=>tn.clock_in_early_minutes) and s.ends_at
      order by abs(extract(epoch from (s.starts_at - now()))) limit 1;
  end if;
  if sh.id is null then reasons := array_append(reasons, 'no_assigned_shift'::text);
  elsif now() < sh.starts_at - make_interval(mins=>tn.clock_in_early_minutes) or now() > sh.ends_at then raise exception 'ATT_OUTSIDE_WINDOW: outside the clock-in window for this shift' using errcode='P0001';
  else
    select * into st from public.sites where id=sh.site_id;
    if now() > sh.starts_at + make_interval(mins=>tn.late_grace_minutes) then late := ceil(extract(epoch from (now()-sh.starts_at))/60)::int; stat := 'late'; reasons := array_append(reasons, 'late_arrival'::text); end if;
    if p_lat is null then reasons := array_append(reasons, 'no_gps'::text);
    elsif st.latitude is null or st.longitude is null then reasons := array_append(reasons, 'site_not_geolocated'::text);
    else
      dist := private.haversine_m(p_lat,p_lng,st.latitude,st.longitude); radius := coalesce(st.geofence_radius_m, tn.geofence_default_radius_m);
      if p_accuracy_m is not null and p_accuracy_m > radius then reasons := array_append(reasons, 'gps_inaccurate'::text);
      elsif dist <= radius then lvl := 'gps_assisted';
      else reasons := array_append(reasons, 'outside_geofence'::text); end if;
    end if;
  end if;
  insert into public.attendance(tenant_id,employee_id,shift_id,attendance_date,clock_in,status,exception_reason,clock_in_lat,clock_in_lng,clock_in_accuracy_m,clock_in_distance_m,verification_level,late_minutes)
  values (me.tenant_id,me.employee_id,sh.id,(coalesce(sh.starts_at,now()) at time zone tn.timezone)::date,now(),stat,nullif(array_to_string(reasons,','),''),p_lat,p_lng,p_accuracy_m,round(dist,1),lvl,late)
  returning * into res;
  return res;
end $$;

create or replace function public.attendance_clock_out(p_lat numeric default null, p_lng numeric default null) returns public.attendance
language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); a public.attendance; sh public.shifts; tn public.tenants; st public.sites; dist numeric; stat text := 'off_duty';
begin
  if me.employee_id is null then raise exception 'Your account is not linked to an employee record' using errcode='42501'; end if;
  if (p_lat is null) <> (p_lng is null) then raise exception 'Invalid coordinates' using errcode='22023'; end if;
  select * into a from public.attendance where employee_id=me.employee_id and clock_in is not null and clock_out is null for update;
  if not found then raise exception 'ATT_NOT_CLOCKED_IN: no open attendance record' using errcode='P0001'; end if;
  select * into tn from public.tenants where id=a.tenant_id;
  if a.shift_id is not null then
    select * into sh from public.shifts where id=a.shift_id; select * into st from public.sites where id=sh.site_id;
    if now() < sh.ends_at - make_interval(mins=>tn.late_grace_minutes) then stat := 'early_departure'; end if;
    if p_lat is not null and st.latitude is not null then dist := private.haversine_m(p_lat,p_lng,st.latitude,st.longitude); end if;
  end if;
  update public.attendance set clock_out=now(), status=stat, clock_out_lat=p_lat, clock_out_lng=p_lng, clock_out_distance_m=round(dist,1) where id=a.id returning * into a;
  return a;
end $$;

create or replace function public.attendance_supervisor_verify(p_attendance_id uuid) returns public.attendance
language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); a public.attendance;
begin
  if not private.role_is_supervision(me.role) then raise exception 'Not authorised' using errcode='42501'; end if;
  select * into a from public.attendance where id=p_attendance_id for update;
  if not found or (a.tenant_id is distinct from me.tenant_id and not private.is_platform()) then raise exception 'Attendance record not found' using errcode='42501'; end if;
  if a.employee_id is not distinct from me.employee_id then raise exception 'You cannot verify your own attendance' using errcode='42501'; end if;
  if a.clock_in is null then raise exception 'Nothing to verify: no clock-in recorded' using errcode='P0001'; end if;
  update public.attendance set verification_level='supervisor_verified', supervisor_verified_by=me.user_id, supervisor_verified_at=now() where id=a.id returning * into a;
  return a;
end $$;

create or replace function public.attendance_correct(p_attendance_id uuid, p_clock_in timestamptz, p_clock_out timestamptz, p_reason text) returns public.attendance
language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); a public.attendance;
begin
  if not private.role_is_supervision(me.role) then raise exception 'Not authorised' using errcode='42501'; end if;
  if p_reason is null or length(btrim(p_reason)) < 5 then raise exception 'A correction reason of at least 5 characters is required' using errcode='22023'; end if;
  select * into a from public.attendance where id=p_attendance_id for update;
  if not found or (a.tenant_id is distinct from me.tenant_id and not private.is_platform()) then raise exception 'Attendance record not found' using errcode='42501'; end if;
  if a.employee_id is not distinct from me.employee_id then raise exception 'You cannot correct your own attendance' using errcode='42501'; end if;
  if p_clock_out is not null and p_clock_in is not null and p_clock_out < p_clock_in then raise exception 'Clock-out precedes clock-in' using errcode='22023'; end if;
  update public.attendance set original_clock_in=coalesce(original_clock_in,clock_in), original_clock_out=coalesce(original_clock_out,clock_out),
    clock_in=coalesce(p_clock_in,clock_in), clock_out=coalesce(p_clock_out,clock_out), corrected_by=me.user_id, corrected_at=now(), correction_reason=btrim(p_reason),
    verification_level='supervisor_verified', supervisor_verified_by=me.user_id, supervisor_verified_at=now(),
    status=case when coalesce(p_clock_out,clock_out) is not null then 'off_duty' else status end
  where id=a.id returning * into a;
  return a;
end $$;

create or replace function public.attendance_mark_missed(p_shift_id uuid, p_employee_id uuid, p_reason text) returns public.attendance
language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); sh public.shifts; tn public.tenants; a public.attendance;
begin
  if not private.role_is_supervision(me.role) then raise exception 'Not authorised' using errcode='42501'; end if;
  select * into sh from public.shifts where id=p_shift_id;
  if not found or (sh.tenant_id is distinct from me.tenant_id and not private.is_platform()) then raise exception 'Shift not found' using errcode='42501'; end if;
  select * into tn from public.tenants where id=sh.tenant_id;
  if not exists (select 1 from public.shift_assignments where shift_id=sh.id and employee_id=p_employee_id and assignment_status='assigned') then raise exception 'Employee is not assigned to this shift' using errcode='P0002'; end if;
  if now() < sh.starts_at + make_interval(mins=>tn.late_grace_minutes) then raise exception 'The shift has not yet passed its grace period' using errcode='P0001'; end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'A reason is required' using errcode='22023'; end if;
  insert into public.attendance(tenant_id,employee_id,shift_id,attendance_date,status,exception_reason,verification_level,supervisor_verified_by,supervisor_verified_at)
  values (sh.tenant_id,p_employee_id,sh.id,(sh.starts_at at time zone tn.timezone)::date,'missed_shift',btrim(p_reason),'supervisor_verified',me.user_id,now())
  on conflict (shift_id,employee_id) where shift_id is not null do update set status='missed_shift', exception_reason=excluded.exception_reason returning * into a;
  return a;
end $$;
revoke all on function public.attendance_clock_in(uuid,numeric,numeric,numeric), public.attendance_clock_out(numeric,numeric), public.attendance_supervisor_verify(uuid),
  public.attendance_correct(uuid,timestamptz,timestamptz,text), public.attendance_mark_missed(uuid,uuid,text) from public, anon;
grant execute on function public.attendance_clock_in(uuid,numeric,numeric,numeric), public.attendance_clock_out(numeric,numeric), public.attendance_supervisor_verify(uuid),
  public.attendance_correct(uuid,timestamptz,timestamptz,text), public.attendance_mark_missed(uuid,uuid,text) to authenticated;

-- ============================================================ module 6: incidents + occurrence book
create or replace function private.incident_before_insert() returns trigger language plpgsql security definer set search_path='' as $$
declare tz text;
begin
  select timezone into tz from public.tenants where id=new.tenant_id;
  if new.reference_no is null then
    new.reference_no := 'INC-'||to_char(now() at time zone coalesce(tz,'UTC'),'YYYY')||'-'||lpad(private.next_counter(new.tenant_id,'incident')::text,6,'0');
  end if;
  return new;
end $$;
create or replace function private.incident_after_insert() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.incident_events(tenant_id,incident_id,event_type,to_status,note,actor_user_id) values (new.tenant_id,new.id,'reported','open',new.title,new.reported_by);
  perform private.notify_roles(new.tenant_id, array['administrator','operations_manager','area_manager','site_supervisor'], 'incident_reported',
     case when new.severity in ('high','critical') then 'URGENT: ' else '' end||'Incident '||new.reference_no, new.title,
     case when new.severity in ('high','critical') then 'critical' else 'warning' end, 'incident', new.id);
  return null;
end $$;
revoke all on function private.incident_before_insert(), private.incident_after_insert() from public, anon, authenticated;
drop trigger if exists vimba_incident_ref on public.incidents;
create trigger vimba_incident_ref before insert on public.incidents for each row execute function private.incident_before_insert();
drop trigger if exists vimba_incident_events on public.incidents;
create trigger vimba_incident_events after insert on public.incidents for each row execute function private.incident_after_insert();

create or replace function public.incident_transition(p_incident_id uuid, p_to_status text, p_note text default null, p_resolution text default null) returns public.incidents
language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); i public.incidents; ok boolean; old_status text;
begin
  if not private.role_is_supervision(me.role) then raise exception 'Not authorised' using errcode='42501'; end if;
  select * into i from public.incidents where id=p_incident_id for update;
  if not found or (i.tenant_id is distinct from me.tenant_id and not private.is_platform()) then raise exception 'Incident not found' using errcode='42501'; end if;
  old_status := i.status;
  ok := case
    when i.status='open' and p_to_status in ('under_review','escalated') then true
    when i.status='under_review' and p_to_status in ('escalated','resolved') then true
    when i.status='escalated' and p_to_status in ('under_review','resolved') then true
    when i.status='resolved' and p_to_status in ('closed','under_review') then private.role_is_mgmt(me.role)  -- closure/reopen is a management approval
    else false end;
  if not ok then raise exception 'INCIDENT_TRANSITION: % -> % is not permitted for your role', i.status, p_to_status using errcode='P0001'; end if;
  if p_to_status='resolved' and (p_resolution is null or length(btrim(p_resolution)) < 5) then raise exception 'A resolution summary is required' using errcode='22023'; end if;
  update public.incidents set status=p_to_status,
    first_response_at = coalesce(first_response_at, case when status='open' then now() end),
    escalated_at = case when p_to_status='escalated' then now() else escalated_at end,
    resolved_at = case when p_to_status='resolved' then now() when p_to_status='under_review' then null else resolved_at end,
    resolution = case when p_to_status='resolved' then btrim(p_resolution) else resolution end,
    closed_at = case when p_to_status='closed' then now() else closed_at end,
    closed_by = case when p_to_status='closed' then me.user_id else closed_by end
  where id=i.id returning * into i;
  insert into public.incident_events(tenant_id,incident_id,event_type,from_status,to_status,note,actor_user_id)
  values (i.tenant_id,i.id,case when p_to_status='escalated' then 'escalation' else 'status_change' end,
          old_status, p_to_status, coalesce(p_note,p_resolution), me.user_id);
  if p_to_status='escalated' then
    perform private.notify_roles(i.tenant_id, array['administrator','operations_manager','area_manager'],'incident_escalated','Incident escalated: '||i.reference_no,i.title,'critical','incident',i.id);
  end if;
  if p_to_status='closed' and i.reported_by is not null then
    insert into public.notifications(tenant_id,recipient_user_id,type,title,message,entity_type,entity_id) values (i.tenant_id,i.reported_by,'incident_closed','Incident closed: '||i.reference_no,i.title,'incident',i.id);
  end if;
  return i;
end $$;

create or replace function public.incident_assign(p_incident_id uuid, p_user_id uuid, p_note text default null) returns public.incidents
language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); i public.incidents;
begin
  if not private.role_is_supervision(me.role) then raise exception 'Not authorised' using errcode='42501'; end if;
  select * into i from public.incidents where id=p_incident_id for update;
  if not found or (i.tenant_id is distinct from me.tenant_id and not private.is_platform()) then raise exception 'Incident not found' using errcode='42501'; end if;
  if not exists (select 1 from public.profiles where user_id=p_user_id and tenant_id=i.tenant_id and status='active' and private.role_is_supervision(role)) then raise exception 'Assignee must be an active supervisor or manager in this tenant' using errcode='22023'; end if;
  update public.incidents set assigned_to=p_user_id where id=i.id returning * into i;
  insert into public.incident_events(tenant_id,incident_id,event_type,note,actor_user_id) values (i.tenant_id,i.id,'assignment',coalesce(p_note,'Assigned to '||p_user_id::text),me.user_id);
  insert into public.notifications(tenant_id,recipient_user_id,type,title,message,entity_type,entity_id) values (i.tenant_id,p_user_id,'incident_assigned','Incident assigned: '||i.reference_no,i.title,'incident',i.id);
  return i;
end $$;

create or replace function public.incident_add_event(p_incident_id uuid, p_event_type text, p_note text, p_evidence_path text default null) returns public.incident_events
language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); i public.incidents; ev public.incident_events; sup boolean;
begin
  if p_event_type not in ('investigation_note','corrective_action','review','evidence_added') then raise exception 'Invalid event type' using errcode='22023'; end if;
  select * into i from public.incidents where id=p_incident_id for update;
  if not found or (i.tenant_id is distinct from me.tenant_id and not private.is_platform()) then raise exception 'Incident not found' using errcode='42501'; end if;
  sup := private.role_is_supervision(me.role);
  if not sup and not (p_event_type='evidence_added' and i.reported_by=me.user_id and i.status in ('open','under_review')) then raise exception 'Not authorised' using errcode='42501'; end if;
  if i.status='closed' then raise exception 'Closed incidents are read-only' using errcode='P0001'; end if;
  if p_event_type='evidence_added' then
    if p_evidence_path is null or p_evidence_path not like i.tenant_id::text||'/incidents/'||i.id::text||'/%' then raise exception 'Evidence must be stored under the incident folder of your tenant' using errcode='22023'; end if;
    update public.incidents set evidence_paths = array_append(evidence_paths, p_evidence_path) where id=i.id;
  elsif p_note is null or length(btrim(p_note)) < 3 then raise exception 'A note is required' using errcode='22023';
  end if;
  if p_event_type='review' then update public.incidents set supervisor_review=btrim(p_note) where id=i.id; end if;
  if p_event_type='corrective_action' then update public.incidents set actions_taken=btrim(coalesce(actions_taken||E'\n','')||p_note) where id=i.id; end if;
  insert into public.incident_events(tenant_id,incident_id,event_type,note,actor_user_id) values (i.tenant_id,i.id,p_event_type,coalesce(p_note,p_evidence_path),me.user_id) returning * into ev;
  return ev;
end $$;

create or replace function public.ob_add_entry(p_site_id uuid, p_body text, p_category text default 'general', p_post_id uuid default null, p_incident_id uuid default null, p_occurred_at timestamptz default null, p_corrects uuid default null)
returns public.occurrence_book_entries language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); s public.sites; prev text; n bigint; h text; res public.occurrence_book_entries; ts timestamptz := coalesce(p_occurred_at, now());
begin
  select * into s from public.sites where id=p_site_id;
  if not found or (s.tenant_id is distinct from me.tenant_id) then raise exception 'Site not found' using errcode='42501'; end if;
  if not (private.role_is_supervision(me.role) or (me.role='guard' and exists (select 1 from public.employees e where e.id=me.employee_id and e.site_id=s.id)
      or me.role='guard' and exists (select 1 from public.shift_assignments a join public.shifts sh on sh.id=a.shift_id where a.employee_id=me.employee_id and a.assignment_status='assigned' and sh.site_id=s.id and sh.status<>'cancelled' and now() between sh.starts_at - interval '2 hours' and sh.ends_at + interval '2 hours'))) then
    raise exception 'You are not assigned to this site' using errcode='42501'; end if;
  if p_body is null or length(btrim(p_body)) < 1 or length(p_body) > 5000 then raise exception 'Entry text must be 1-5000 characters' using errcode='22023'; end if;
  if ts > now() + interval '5 minutes' then raise exception 'Entry time cannot be in the future' using errcode='22023'; end if;
  if p_corrects is not null and not exists (select 1 from public.occurrence_book_entries where id=p_corrects and site_id=p_site_id) then raise exception 'Corrected entry not found at this site' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ob:'||p_site_id::text,0));
  select entry_hash into prev from public.occurrence_book_entries where site_id=p_site_id order by entry_no desc limit 1;
  n := private.next_counter(s.tenant_id,'ob:'||p_site_id::text);
  h := private.sha256hex(coalesce(prev,'GENESIS')||'|'||n||'|'||p_site_id||'|'||ts::text||'|'||btrim(p_body)||'|'||me.user_id);
  insert into public.occurrence_book_entries(tenant_id,site_id,post_id,entry_no,occurred_at,category,body,incident_id,corrects_entry_id,entered_by,prev_hash,entry_hash)
  values (s.tenant_id,s.id,p_post_id,n,ts,coalesce(p_category,'general'),btrim(p_body),p_incident_id,p_corrects,me.user_id,prev,h) returning * into res;
  return res;
end $$;

create or replace function public.ob_verify_chain(p_site_id uuid) returns integer language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); r record; prev text := null; broken integer := 0;
begin
  if not private.role_is_supervision(me.role) then raise exception 'Not authorised' using errcode='42501'; end if;
  if not exists (select 1 from public.sites where id=p_site_id and tenant_id=me.tenant_id) then raise exception 'Site not found' using errcode='42501'; end if;
  for r in select * from public.occurrence_book_entries where site_id=p_site_id order by entry_no loop
    if r.prev_hash is distinct from prev or r.entry_hash <> private.sha256hex(coalesce(prev,'GENESIS')||'|'||r.entry_no||'|'||r.site_id||'|'||r.occurred_at::text||'|'||r.body||'|'||r.entered_by) then broken := broken + 1; end if;
    prev := r.entry_hash;
  end loop;
  return broken;
end $$;
revoke all on function public.incident_transition(uuid,text,text,text), public.incident_assign(uuid,uuid,text), public.incident_add_event(uuid,text,text,text),
  public.ob_add_entry(uuid,text,text,uuid,uuid,timestamptz,uuid), public.ob_verify_chain(uuid) from public, anon;
grant execute on function public.incident_transition(uuid,text,text,text), public.incident_assign(uuid,uuid,text), public.incident_add_event(uuid,text,text,text),
  public.ob_add_entry(uuid,text,text,uuid,uuid,timestamptz,uuid), public.ob_verify_chain(uuid) to authenticated;

-- ============================================================ module 5: patrols
create or replace function public.patrol_set_checkpoint_qr(p_checkpoint_id uuid, p_token text) returns void language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller();
begin
  if not private.role_is_supervision(me.role) then raise exception 'Not authorised' using errcode='42501'; end if;
  if p_token is null or length(p_token) < 16 then raise exception 'QR token must be at least 16 characters' using errcode='22023'; end if;
  update public.patrol_checkpoints set qr_secret_hash=private.sha256hex(p_token), verification_type='qr' where id=p_checkpoint_id and tenant_id=me.tenant_id;
  if not found then raise exception 'Checkpoint not found' using errcode='42501'; end if;
end $$;

create or replace function public.patrol_assign(p_route_id uuid, p_employee_id uuid, p_scheduled_for timestamptz, p_due_at timestamptz default null) returns public.patrol_runs
language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); r public.patrol_runs;
begin
  if not private.role_is_supervision(me.role) then raise exception 'Not authorised' using errcode='42501'; end if;
  if not exists (select 1 from public.patrol_routes where id=p_route_id and tenant_id=me.tenant_id and status='active') then raise exception 'Active route not found' using errcode='42501'; end if;
  if not exists (select 1 from public.patrol_checkpoints where route_id=p_route_id and status='active') then raise exception 'Route has no checkpoints' using errcode='P0001'; end if;
  insert into public.patrol_runs(tenant_id,route_id,employee_id,status,scheduled_for,due_at,assigned_by) values (me.tenant_id,p_route_id,p_employee_id,'scheduled',p_scheduled_for,p_due_at,me.user_id) returning * into r;
  perform private.notify_employee(me.tenant_id,p_employee_id,'patrol_assigned','Patrol assigned','A patrol has been assigned to you','patrol_run',r.id);
  return r;
end $$;

create or replace function public.patrol_start(p_run_id uuid) returns public.patrol_runs language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); r public.patrol_runs;
begin
  select * into r from public.patrol_runs where id=p_run_id for update;
  if not found or r.employee_id is distinct from me.employee_id then raise exception 'Patrol not found' using errcode='42501'; end if;
  if r.status <> 'scheduled' then raise exception 'PATROL_STATE: patrol is %', r.status using errcode='P0001'; end if;
  update public.patrol_runs set status='in_progress', started_at=now() where id=r.id returning * into r;
  return r;
end $$;

create or replace function public.patrol_record_scan(p_run_id uuid, p_checkpoint_id uuid, p_client_event_id uuid, p_observed_at timestamptz, p_method text,
  p_lat numeric default null, p_lng numeric default null, p_accuracy_m numeric default null, p_qr_token text default null, p_evidence_path text default null)
returns public.patrol_checkpoint_events language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); r public.patrol_runs; c public.patrol_checkpoints; ev public.patrol_checkpoint_events; ok boolean := false; dist numeric; reasons text[] := '{}';
begin
  if p_method not in ('gps','qr','manual') then raise exception 'Invalid verification method' using errcode='22023'; end if;
  select * into ev from public.patrol_checkpoint_events where tenant_id=me.tenant_id and client_event_id=p_client_event_id;
  if found then
    if ev.run_id <> p_run_id then raise exception 'Event id already used for another patrol' using errcode='23505'; end if;
    return ev;  -- idempotent replay from the offline queue
  end if;
  select * into r from public.patrol_runs where id=p_run_id for update;
  if not found or r.employee_id is distinct from me.employee_id then raise exception 'Patrol not found' using errcode='42501'; end if;
  if r.status <> 'in_progress' then raise exception 'PATROL_STATE: patrol is %', r.status using errcode='P0001'; end if;
  select * into c from public.patrol_checkpoints where id=p_checkpoint_id and route_id=r.route_id and status='active';
  if not found then raise exception 'Checkpoint does not belong to this patrol route' using errcode='22023'; end if;
  if p_evidence_path is not null and p_evidence_path not like me.tenant_id::text||'/patrols/%' then raise exception 'Evidence must be stored under your tenant patrol folder' using errcode='22023'; end if;
  if p_observed_at > now() + interval '5 minutes' then reasons := array_append(reasons, 'device_clock_ahead'::text); end if;
  if p_method = 'qr' then
    if c.verification_type <> 'qr' then reasons := array_append(reasons, 'method_mismatch'::text);
    elsif p_qr_token is not null and private.sha256hex(p_qr_token) = c.qr_secret_hash then ok := true;
    else reasons := array_append(reasons, 'qr_mismatch'::text); end if;
  elsif p_method = 'gps' then
    if c.verification_type <> 'gps' then reasons := array_append(reasons, 'method_mismatch'::text);
    elsif p_lat is null or p_lng is null then reasons := array_append(reasons, 'no_gps'::text);
    else
      dist := private.haversine_m(p_lat,p_lng,c.latitude,c.longitude);
      if p_accuracy_m is not null and p_accuracy_m > c.radius_m * 2 then reasons := array_append(reasons, 'gps_inaccurate'::text);
      elsif dist <= c.radius_m then ok := true; else reasons := array_append(reasons, 'outside_radius'::text); end if;
    end if;
  else reasons := array_append(reasons, 'manual_entry_unverified'::text); end if;
  insert into public.patrol_checkpoint_events(tenant_id,run_id,checkpoint_id,client_event_id,observed_at,verification_method,verified,latitude,longitude,accuracy_m,distance_m,evidence_path,exception_reason)
  values (me.tenant_id,r.id,c.id,p_client_event_id,p_observed_at,p_method,ok,p_lat,p_lng,p_accuracy_m,round(dist,1),p_evidence_path,nullif(array_to_string(reasons,','),'')) returning * into ev;
  return ev;
end $$;

create or replace function public.patrol_complete(p_run_id uuid) returns public.patrol_runs language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); r public.patrol_runs; missed integer;
begin
  select * into r from public.patrol_runs where id=p_run_id for update;
  if not found or r.employee_id is distinct from me.employee_id then raise exception 'Patrol not found' using errcode='42501'; end if;
  if r.status <> 'in_progress' then raise exception 'PATROL_STATE: patrol is %', r.status using errcode='P0001'; end if;
  select count(*) into missed from public.patrol_checkpoints c where c.route_id=r.route_id and c.status='active' and c.mandatory
    and not exists (select 1 from public.patrol_checkpoint_events e where e.run_id=r.id and e.checkpoint_id=c.id and e.verified);
  update public.patrol_runs set status=case when missed=0 then 'completed' else 'completed_with_exceptions' end, completed_at=now(), missed_checkpoints=missed where id=r.id returning * into r;
  if missed > 0 then perform private.notify_roles(r.tenant_id, array['administrator','operations_manager','area_manager','site_supervisor'],'patrol_exceptions','Patrol completed with missed checkpoints', missed||' mandatory checkpoint(s) were not verified','warning','patrol_run',r.id); end if;
  return r;
end $$;

create or replace function public.patrol_review(p_run_id uuid, p_notes text) returns public.patrol_runs language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); r public.patrol_runs;
begin
  if not private.role_is_supervision(me.role) then raise exception 'Not authorised' using errcode='42501'; end if;
  select * into r from public.patrol_runs where id=p_run_id for update;
  if not found or (r.tenant_id is distinct from me.tenant_id and not private.is_platform()) then raise exception 'Patrol not found' using errcode='42501'; end if;
  if r.status not in ('completed','completed_with_exceptions') then raise exception 'Only completed patrols can be reviewed' using errcode='P0001'; end if;
  update public.patrol_runs set reviewed_by=me.user_id, reviewed_at=now(), review_notes=btrim(coalesce(p_notes,'')) where id=r.id returning * into r;
  return r;
end $$;
revoke all on function public.patrol_set_checkpoint_qr(uuid,text), public.patrol_assign(uuid,uuid,timestamptz,timestamptz), public.patrol_start(uuid),
  public.patrol_record_scan(uuid,uuid,uuid,timestamptz,text,numeric,numeric,numeric,text,text), public.patrol_complete(uuid), public.patrol_review(uuid,text) from public, anon;
grant execute on function public.patrol_set_checkpoint_qr(uuid,text), public.patrol_assign(uuid,uuid,timestamptz,timestamptz), public.patrol_start(uuid),
  public.patrol_record_scan(uuid,uuid,uuid,timestamptz,text,numeric,numeric,numeric,text,text), public.patrol_complete(uuid), public.patrol_review(uuid,text) to authenticated;

-- ============================================================ module 7: compliance
create or replace function public.compliance_verify(p_item_id uuid, p_approve boolean, p_notes text default null) returns public.compliance_items
language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); c public.compliance_items;
begin
  if me.role::text not in ('platform_owner','super_administrator','administrator','compliance') then raise exception 'Not authorised to verify documents' using errcode='42501'; end if;
  select * into c from public.compliance_items where id=p_item_id for update;
  if not found or (c.tenant_id is distinct from me.tenant_id and not private.is_platform()) then raise exception 'Compliance record not found' using errcode='42501'; end if;
  if not p_approve and (p_notes is null or length(btrim(p_notes)) < 3) then raise exception 'A rejection reason is required' using errcode='22023'; end if;
  update public.compliance_items set verification_status=case when p_approve then 'verified' else 'rejected' end, verified_by=me.user_id, verified_at=now(), notes=coalesce(btrim(p_notes),notes) where id=c.id returning * into c;
  if c.responsible_user_id is not null then
    insert into public.notifications(tenant_id,recipient_user_id,type,title,message,entity_type,entity_id) values (c.tenant_id,c.responsible_user_id,'compliance_review','Compliance document '||c.verification_status,c.subject_name||' – '||c.document_type,'compliance_item',c.id);
  end if;
  return c;
end $$;

create or replace function public.compliance_renew(p_old_item_id uuid, p_issue_date date, p_expiry_date date, p_document_number text default null, p_storage_path text default null) returns public.compliance_items
language plpgsql security definer set search_path='' as $$
declare me public.profiles := private.caller(); o public.compliance_items; n public.compliance_items;
begin
  if me.role::text not in ('platform_owner','super_administrator','administrator','operations_manager','hr','compliance') then raise exception 'Not authorised' using errcode='42501'; end if;
  select * into o from public.compliance_items where id=p_old_item_id for update;
  if not found or (o.tenant_id is distinct from me.tenant_id and not private.is_platform()) then raise exception 'Compliance record not found' using errcode='42501'; end if;
  if o.superseded_by is not null then raise exception 'This record has already been renewed' using errcode='P0001'; end if;
  if p_expiry_date is null or p_issue_date is null or p_expiry_date < p_issue_date then raise exception 'Valid issue and expiry dates are required' using errcode='22023'; end if;
  if p_storage_path is not null and p_storage_path not like o.tenant_id::text||'/%' then raise exception 'Document must be stored under your tenant folder' using errcode='22023'; end if;
  insert into public.compliance_items(tenant_id,employee_id,site_id,requirement_id,subject_name,document_type,document_number,issue_date,expiry_date,storage_path,responsible_user_id,verification_status)
  values (o.tenant_id,o.employee_id,o.site_id,o.requirement_id,o.subject_name,o.document_type,p_document_number,p_issue_date,p_expiry_date,p_storage_path,o.responsible_user_id,'pending') returning * into n;
  update public.compliance_items set superseded_by=n.id where id=o.id;
  return n;
end $$;
revoke all on function public.compliance_verify(uuid,boolean,text), public.compliance_renew(uuid,date,date,text,text) from public, anon;
grant execute on function public.compliance_verify(uuid,boolean,text), public.compliance_renew(uuid,date,date,text,text) to authenticated;

-- Reporting views (security_invoker: the caller's RLS applies)
create or replace view public.v_compliance_status with (security_invoker=true) as
select c.*, case
    when c.superseded_by is not null then 'superseded'
    when c.verification_status='rejected' then 'rejected'
    when c.expiry_date is null then 'no_expiry'
    when c.expiry_date < (now() at time zone t.timezone)::date then 'expired'
    when c.expiry_date <= (now() at time zone t.timezone)::date + coalesce(r.warning_days, t.compliance_warning_days) then 'expiring'
    else 'valid' end as effective_status,
  (c.expiry_date - (now() at time zone t.timezone)::date) as days_to_expiry
from public.compliance_items c join public.tenants t on t.id=c.tenant_id left join public.compliance_requirements r on r.id=c.requirement_id;

create or replace view public.v_compliance_gaps with (security_invoker=true) as
select r.tenant_id, r.id as requirement_id, r.name as requirement_name, 'employee'::text as subject_type, e.id as subject_id, e.full_name as subject_name,
  case when i.id is null then 'missing' when i.effective_status='expired' then 'expired' else 'unverified' end as gap
from public.compliance_requirements r
join public.employees e on e.tenant_id=r.tenant_id and e.employment_status='active'
left join public.sites s on s.id=e.site_id
left join lateral (select v.id, v.effective_status, v.verification_status from public.v_compliance_status v
   where v.requirement_id=r.id and v.employee_id=e.id and v.effective_status not in ('superseded','rejected')
   order by (v.verification_status='verified') desc, v.expiry_date desc nulls first limit 1) i on true
where r.applies_to='employee' and r.status='active' and r.mandatory and (r.client_id is null or s.client_id=r.client_id) and (r.site_id is null or e.site_id=r.site_id)
  and (i.id is null or i.effective_status='expired' or i.verification_status<>'verified')
union all
select r.tenant_id, r.id, r.name, 'site', s.id, s.name,
  case when i.id is null then 'missing' when i.effective_status='expired' then 'expired' else 'unverified' end
from public.compliance_requirements r
join public.sites s on s.tenant_id=r.tenant_id and s.status='active'
left join lateral (select v.id, v.effective_status, v.verification_status from public.v_compliance_status v
   where v.requirement_id=r.id and v.site_id=s.id and v.effective_status not in ('superseded','rejected')
   order by (v.verification_status='verified') desc, v.expiry_date desc nulls first limit 1) i on true
where r.applies_to='site' and r.status='active' and r.mandatory and (r.client_id is null or s.client_id=r.client_id) and (r.site_id is null or s.id=r.site_id)
  and (i.id is null or i.effective_status='expired' or i.verification_status<>'verified');

create or replace function public.compliance_generate_expiry_notifications(p_tenant uuid default null) returns integer
language plpgsql security definer set search_path='' as $$
declare me public.profiles; tid uuid; n integer := 0; c integer;
begin
  if private.is_trusted_caller() then tid := p_tenant;
  else me := private.caller();
    if me.role::text not in ('platform_owner','super_administrator','administrator','compliance') or me.tenant_id is null then raise exception 'Not authorised' using errcode='42501'; end if;
    tid := me.tenant_id; end if;
  insert into public.notifications(tenant_id,recipient_user_id,type,title,message,severity,entity_type,entity_id)
  select v.tenant_id, p.user_id, 'compliance_expiry',
         case when v.effective_status='expired' then 'Compliance expired' else 'Compliance expiring' end,
         v.subject_name||' – '||v.document_type||' ('||v.expiry_date||')', case when v.effective_status='expired' then 'critical' else 'warning' end, 'compliance_item', v.id
  from public.v_compliance_status v join public.profiles p on p.tenant_id=v.tenant_id and p.status='active' and p.role::text in ('administrator','compliance')
  where v.effective_status in ('expired','expiring') and (tid is null or v.tenant_id=tid)
  on conflict do nothing;
  get diagnostics c = row_count; return c;
end $$;
revoke all on function public.compliance_generate_expiry_notifications(uuid) from public, anon;
grant execute on function public.compliance_generate_expiry_notifications(uuid) to authenticated, service_role;

-- ============================================================ notifications
create or replace function public.notifications_mark_all_read() returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  update public.notifications set read_at=now() where recipient_user_id=(select auth.uid()) and read_at is null;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.notifications_mark_all_read() from public, anon;
grant execute on function public.notifications_mark_all_read() to authenticated;

-- ============================================================ operational views
create or replace view public.v_shift_coverage with (security_invoker=true) as
select s.id as shift_id, s.tenant_id, s.site_id, s.post_id, s.starts_at, s.ends_at, s.status, s.required_staff,
  coalesce(a.assigned,0)::int as assigned_staff, greatest(s.required_staff-coalesce(a.assigned,0),0)::int as shortage,
  (s.starts_at > now()) as is_future, (s.status<>'cancelled' and s.required_staff>coalesce(a.assigned,0)) as is_understaffed
from public.shifts s
left join lateral (select count(*) as assigned from public.shift_assignments sa where sa.shift_id=s.id and sa.assignment_status='assigned') a on true;

create or replace view public.v_employee_weekly_hours with (security_invoker=true) as
select sa.tenant_id, sa.employee_id, date_trunc('week', s.starts_at at time zone t.timezone)::date as week_start,
  round(sum(extract(epoch from (s.ends_at-s.starts_at))/3600)::numeric,2) as scheduled_hours,
  round(greatest(sum(extract(epoch from (s.ends_at-s.starts_at))/3600)-t.weekly_overtime_threshold_hours,0)::numeric,2) as overtime_hours,
  t.weekly_overtime_threshold_hours as threshold_hours
from public.shift_assignments sa join public.shifts s on s.id=sa.shift_id and s.status<>'cancelled' join public.tenants t on t.id=sa.tenant_id
where sa.assignment_status='assigned' group by sa.tenant_id, sa.employee_id, date_trunc('week', s.starts_at at time zone t.timezone), t.weekly_overtime_threshold_hours;

create or replace view public.v_attendance_reconciliation with (security_invoker=true) as
select sa.tenant_id, s.id as shift_id, s.site_id, s.starts_at, s.ends_at, sa.employee_id, a.id as attendance_id, a.clock_in, a.clock_out, a.late_minutes, a.verification_level, a.exception_reason,
  case when s.status='cancelled' then 'cancelled'
       when a.status in ('absent','missed_shift') then 'absent_recorded'
       when a.clock_in is not null and a.late_minutes>0 then 'late'
       when a.clock_in is not null then 'attended'
       when now() < s.starts_at then 'upcoming'
       when now() <= s.starts_at + make_interval(mins=>t.late_grace_minutes) then 'awaiting_clock_in'
       else 'missing' end as state
from public.shift_assignments sa join public.shifts s on s.id=sa.shift_id join public.tenants t on t.id=sa.tenant_id
left join public.attendance a on a.shift_id=s.id and a.employee_id=sa.employee_id
where sa.assignment_status='assigned';

create or replace view public.v_patrol_checkpoint_status with (security_invoker=true) as
select r.tenant_id, r.id as run_id, c.id as checkpoint_id, c.sequence_no, c.name as checkpoint_name, c.mandatory, e.received_at as verified_at,
  case when e.id is not null then 'verified'
       when r.status in ('completed','completed_with_exceptions','abandoned') then 'missed'
       when exists (select 1 from public.patrol_checkpoint_events x where x.run_id=r.id and x.checkpoint_id=c.id) then 'unverified_attempt'
       else 'pending' end as state,
  exists (select 1 from public.patrol_checkpoint_events x where x.run_id=r.id and x.checkpoint_id=c.id) as attempted,
  (e.id is not null and c.expected_offset_minutes is not null and r.started_at is not null and e.received_at > r.started_at + make_interval(mins=>c.expected_offset_minutes+c.grace_minutes)) as late
from public.patrol_runs r join public.patrol_checkpoints c on c.route_id=r.route_id and c.status='active'
left join lateral (select x.id, x.received_at from public.patrol_checkpoint_events x where x.run_id=r.id and x.checkpoint_id=c.id and x.verified order by x.received_at limit 1) e on true;

create or replace view public.v_incident_sla with (security_invoker=true) as
select i.id as incident_id, i.tenant_id, i.site_id, k.id as contract_id, k.sla_incident_response_minutes, k.sla_incident_resolution_hours,
  case when k.sla_incident_response_minutes is null then null
       else coalesce(i.first_response_at, now()) > i.created_at + make_interval(mins=>k.sla_incident_response_minutes) end as response_breached,
  case when k.sla_incident_resolution_hours is null then null
       else coalesce(i.resolved_at, now()) > i.created_at + make_interval(hours=>k.sla_incident_resolution_hours) end as resolution_breached
from public.incidents i left join public.sites s on s.id=i.site_id left join public.contracts k on k.id=s.contract_id and k.status='active';

create or replace view public.v_operational_analytics with (security_invoker=true) as
select t.id as tenant_id, t.name as tenant_name,
 (select count(*) from public.sites s where s.tenant_id=t.id and s.status='active')::bigint as active_sites,
 (select count(*) from public.employees e where e.tenant_id=t.id and e.employment_status='active')::bigint as active_employees,
 (select count(*) from public.attendance a where a.tenant_id=t.id and a.clock_in is not null and a.clock_out is null)::bigint as on_duty_today,
 (select count(*) from public.incidents i where i.tenant_id=t.id and i.status in ('open','under_review','escalated'))::bigint as open_incidents,
 (select count(*) from public.v_compliance_status c where c.tenant_id=t.id and c.effective_status in ('expired','expiring'))::bigint as compliance_exceptions,
 (select count(*) from public.v_attendance_reconciliation r where r.tenant_id=t.id and r.state in ('late','missing','absent_recorded')
     and r.starts_at >= (date_trunc('day', now() at time zone t.timezone) at time zone t.timezone))::bigint as attendance_exceptions,
 (select count(*) from public.patrol_runs p where p.tenant_id=t.id and p.status in ('completed','completed_with_exceptions') and p.completed_at >= now()-interval '24 hours')::bigint as patrols_completed_24h
from public.tenants t where (t.id=(select private.current_tenant_id()) and (select private.is_internal())) or (select private.is_platform());

grant select on public.v_compliance_status, public.v_compliance_gaps, public.v_shift_coverage, public.v_employee_weekly_hours, public.v_attendance_reconciliation,
  public.v_patrol_checkpoint_status, public.v_incident_sla, public.v_operational_analytics to authenticated;

-- ============================================================ function privilege hygiene (SECURITY DEFINER review)
do $$ declare r record; begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' loop
    execute format('revoke all on function %s from public, anon', r.sig);
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema private revoke execute on functions from public;

-- private schema: nothing is executable by anon/PUBLIC; authenticated may execute only the helpers RLS policies and RPCs call.
do $$ declare r record; begin
  for r in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' loop
    execute format('revoke all on function %s from public, anon', r.sig);
    if r.proname in ('audit_row_change','enforce_same_tenant','forbid_tenant_change','forbid_mutation','audit_log_immutable','employee_history','leave_review',
                     'incident_before_insert','incident_after_insert','next_counter','notify_roles','notify_employee') then
      execute format('revoke all on function %s from authenticated', r.sig);
    end if;
  end loop;
end $$;

-- Final privilege sweep: tables created after security_core inherit Supabase default privileges (ALL to API roles).
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, trigger, references on tables from anon, authenticated;
