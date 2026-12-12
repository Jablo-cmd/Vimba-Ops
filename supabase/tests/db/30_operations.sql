-- Operational workflow tests (rostering, attendance, incidents/OB, patrols, compliance, notifications) against the real database.
create or replace function t.d(h numeric, dayoff int default 1) returns timestamptz language sql stable as $$
  select (date_trunc('day', now() at time zone 'Africa/Johannesburg') + make_interval(days=>dayoff) + make_interval(mins=>(h*60)::int)) at time zone 'Africa/Johannesburg' $$;
update public.sites set latitude=-26.2041, longitude=28.0473 where id=t.uid('siteA1');
update public.sites set latitude=-33.9249, longitude=18.4241 where id=t.uid('siteA2');

-- ---------------------------------------------------------------- rostering
insert into public.shifts(id,tenant_id,site_id,starts_at,ends_at,required_staff) values
 (t.uid('S1'),t.uid('tenantA'),t.uid('siteA1'),t.d(8),t.d(16),1),
 (t.uid('S2'),t.uid('tenantA'),t.uid('siteA1'),t.d(12),t.d(20),1),     -- overlaps S1
 (t.uid('S3'),t.uid('tenantA'),t.uid('siteA1'),t.d(18),t.d(23),1),     -- starts 2h after S1 ends (< 8h rest)
 (t.uid('S4'),t.uid('tenantA'),t.uid('siteA1'),t.d(8,3),t.d(16,3),2);  -- two required
select t.expect('supervisor assigns guard to shift','supA',format($$insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (%L,%L,%L)$$,t.uid('tenantA'),t.uid('S1'),t.uid('empGuardA')),'rows=1');
select t.expect('overlapping assignment rejected','supA',format($$insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (%L,%L,%L)$$,t.uid('tenantA'),t.uid('S2'),t.uid('empGuardA')),'err');
select t.assert('overlap error is ROSTER_OVERLAP', t.try('supA',format($$insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (%L,%L,%L)$$,t.uid('tenantA'),t.uid('S2'),t.uid('empGuardA')))='err:P0001');
select t.expect('rest-period violation rejected','supA',format($$insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (%L,%L,%L)$$,t.uid('tenantA'),t.uid('S3'),t.uid('empGuardA')),'err');
select t.expect('over-capacity assignment rejected (shift full)','supA',format($$insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (%L,%L,%L)$$,t.uid('tenantA'),t.uid('S1'),t.uid('empGuard2A')),'err');
insert into public.leave_types(id,tenant_id,name) values (t.uid('lt'),t.uid('tenantA'),'Annual');
insert into public.leave_requests(id,tenant_id,employee_id,leave_type_id,start_date,end_date,status) values (t.uid('lv1'),t.uid('tenantA'),t.uid('empGuard2A'),t.uid('lt'),(t.d(0,3) at time zone 'Africa/Johannesburg')::date,(t.d(0,3) at time zone 'Africa/Johannesburg')::date,'approved');
select t.expect('assignment during approved leave rejected','supA',format($$insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (%L,%L,%L)$$,t.uid('tenantA'),t.uid('S4'),t.uid('empGuard2A')),'err');
select t.expect('cross-tenant employee cannot be assigned','supA',format($$insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (%L,%L,%L)$$,t.uid('tenantA'),t.uid('S4'),t.uid('empGuardB')),'err');
select t.expect('guard cannot create assignments','guardA',format($$insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (%L,%L,%L)$$,t.uid('tenantA'),t.uid('S4'),t.uid('empGuardA')),'err');
select t.assert('coverage view reports shortage for S4 (2 required, 0 assigned)', (select shortage=2 and is_understaffed and is_future from public.v_shift_coverage where shift_id=t.uid('S4')));
select t.assert('coverage view reports S1 fully staffed', (select shortage=0 and not is_understaffed from public.v_shift_coverage where shift_id=t.uid('S1')));
-- relief workflow
insert into public.employees(id,tenant_id,employee_number,full_name,site_id) values (t.uid('empRelief'),t.uid('tenantA'),'A700','Relief Guard',t.uid('siteA1'));
select t.expect('supervisor replaces assignment atomically','supA',format($$select public.shift_replace_assignment(%L,%L,%L,'sick call')$$,t.uid('S1'),t.uid('empGuardA'),t.uid('empRelief')),'rows=1');
select t.assert('old assignment marked replaced, new assigned', (select count(*) filter (where assignment_status='replaced')=1 and count(*) filter (where assignment_status='assigned')=1 from public.shift_assignments where shift_id=t.uid('S1')));
select t.expect('guard cannot replace assignments','guardA',format($$select public.shift_replace_assignment(%L,%L,%L,'x')$$,t.uid('S1'),t.uid('empRelief'),t.uid('empGuardA')),'err');
select t.expect('cancel requires reason','supA',format($$select public.shift_cancel(%L,'')$$,t.uid('S2')),'err');
select t.expect('supervisor cancels shift','supA',format($$select public.shift_cancel(%L,'client request')$$,t.uid('S2')),'rows=1');
select t.expect('cannot assign to cancelled shift','supA',format($$insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (%L,%L,%L)$$,t.uid('tenantA'),t.uid('S2'),t.uid('empGuard2A')),'err');
select t.expect('other tenant cannot cancel my shift','adminB',format($$select public.shift_cancel(%L,'attack')$$,t.uid('S4')),'err');
-- recurring + cross-midnight
select t.assert('recurring generation creates 10 weekday shifts over two weeks', t.scalar('supA',format($$select public.shifts_generate_recurring(%L,null,%L,%L,'22:00',600,array[1,2,3,4,5],1)$$,t.uid('siteA1'),(t.d(0,10) at time zone 'Africa/Johannesburg')::date,(t.d(0,23) at time zone 'Africa/Johannesburg')::date))='10');
select t.assert('recurring generation is idempotent (re-run creates nothing)', t.scalar('supA',format($$select public.shifts_generate_recurring(%L,null,%L,%L,'22:00',600,array[1,2,3,4,5],1)$$,t.uid('siteA1'),(t.d(0,10) at time zone 'Africa/Johannesburg')::date,(t.d(0,23) at time zone 'Africa/Johannesburg')::date))='0');
do $$ declare n int; begin
  select count(*) into n from public.shifts where recurrence_group is not null; if n<>10 then raise exception 'FAIL expected 10 recurring shifts got %',n; end if;
  if exists(select 1 from public.shifts where recurrence_group is not null and (ends_at at time zone 'Africa/Johannesburg')::date = (starts_at at time zone 'Africa/Johannesburg')::date) then raise exception 'FAIL shifts should cross midnight'; end if;
  raise notice 'PASS recurring shifts cross midnight in tenant timezone (10 created)'; end $$;
select t.expect('guard cannot generate recurring shifts','guardA',format($$select public.shifts_generate_recurring(%L,null,current_date,current_date,'08:00',60,array[1,2,3,4,5,6,7])$$,t.uid('siteA1')),'err');
-- overtime (aligned to a calendar week in the tenant timezone)
create or replace function t.monday() returns int language sql stable as $$ select min(g) from generate_series(20,30) g where extract(isodow from (t.d(0,g) at time zone 'Africa/Johannesburg'))=1 $$;
insert into public.shifts(id,tenant_id,site_id,starts_at,ends_at) select t.uid('OT'||g),t.uid('tenantA'),t.uid('siteA1'),t.d(8,t.monday()+g),t.d(20,t.monday()+g) from generate_series(0,4) g;
insert into public.shift_assignments(tenant_id,shift_id,employee_id) select t.uid('tenantA'),t.uid('OT'||g),t.uid('empRelief') from generate_series(0,4) g;
select t.assert('overtime computed against tenant threshold (60h scheduled vs 45h)', exists(select 1 from public.v_employee_weekly_hours where employee_id=t.uid('empRelief') and scheduled_hours>=45 and overtime_hours>0));

-- ---------------------------------------------------------------- attendance
select t.expect('guard without shift can self-report clock-in','guard2A',$$select public.attendance_clock_in()$$,'rows=1');
select t.assert('unscheduled clock-in is flagged and self_reported', (select verification_level='self_reported' and exception_reason like '%no_assigned_shift%' and clock_in is not null from public.attendance where employee_id=t.uid('empGuard2A') and clock_in is not null and clock_out is null));
select t.expect('double clock-in rejected','guard2A',$$select public.attendance_clock_in()$$,'err');
select t.expect('guard cannot verify attendance','guard2A',format($$select public.attendance_supervisor_verify(%L)$$,(select id from public.attendance where employee_id=t.uid('empGuard2A') and clock_in is not null and clock_out is null)),'err');
select t.expect('supervisor verifies attendance','supA',format($$select public.attendance_supervisor_verify(%L)$$,(select id from public.attendance where employee_id=t.uid('empGuard2A') and clock_in is not null and clock_out is null)),'rows=1');
select t.assert('verification level is supervisor_verified with verifier recorded', (select verification_level='supervisor_verified' and supervisor_verified_by=t.uid('supA') from public.attendance where employee_id=t.uid('empGuard2A') and clock_in is not null and clock_out is null));
select t.expect('guard clocks out','guard2A',$$select public.attendance_clock_out()$$,'rows=1');
select t.expect('clock-out without open record rejected','guard2A',$$select public.attendance_clock_out()$$,'err');
-- shift-linked, GPS-assisted + late
insert into public.shifts(id,tenant_id,site_id,starts_at,ends_at,required_staff) values (t.uid('NOW1'),t.uid('tenantA'),t.uid('siteA1'),now()-interval '30 minutes',now()+interval '7 hours 30 minutes',1);
insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (t.uid('tenantA'),t.uid('NOW1'),t.uid('empGuardA'));
select t.expect('guard clocks in within geofence','guardA',$$select public.attendance_clock_in(null,-26.2042,28.0474,12)$$,'rows=1');
select t.assert('gps_assisted recorded with distance, late 30 min flagged', (select verification_level='gps_assisted' and late_minutes between 29 and 32 and status='late' and clock_in_distance_m<50 and shift_id=t.uid('NOW1') from public.attendance where employee_id=t.uid('empGuardA') and clock_in is not null and clock_out is null));
select t.assert('server clock used (clock_in within 5s of now)', (select abs(extract(epoch from (clock_in-now())))<5 from public.attendance where employee_id=t.uid('empGuardA') and clock_in is not null and clock_out is null));
select t.expect('guard clock-out early flagged','guardA',$$select public.attendance_clock_out(-26.2042,28.0474)$$,'rows=1');
select t.assert('early departure recorded', (select status='early_departure' from public.attendance where employee_id=t.uid('empGuardA') and shift_id=t.uid('NOW1')));
insert into public.shifts(id,tenant_id,site_id,starts_at,ends_at) values (t.uid('NOW2'),t.uid('tenantA'),t.uid('siteA2'),now()-interval '2 minutes',now()+interval '8 hours');
insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (t.uid('tenantA'),t.uid('NOW2'),t.uid('empGuard2A'));
select t.expect('clock-in 1500km from site is accepted but not GPS-verified','guard2A',$$select public.attendance_clock_in(null,-26.2041,28.0473,10)$$,'rows=1');
select t.assert('outside geofence stays self_reported with exception', (select verification_level='self_reported' and exception_reason like '%outside_geofence%' from public.attendance where employee_id=t.uid('empGuard2A') and shift_id=t.uid('NOW2')));
select t.expect('invalid coordinates rejected','guardA',$$select public.attendance_clock_in(null,95,10)$$,'err');
select t.expect('supervisor correction requires a reason','supA',format($$select public.attendance_correct(%L,now()-interval '1 hour',null,'x')$$,(select id from public.attendance where employee_id=t.uid('empGuard2A') and shift_id=t.uid('NOW2'))),'err');
select t.expect('supervisor corrects attendance with reason','supA',format($$select public.attendance_correct(%L,now()-interval '1 hour',null,'Gate log shows earlier arrival')$$,(select id from public.attendance where employee_id=t.uid('empGuard2A') and shift_id=t.uid('NOW2'))),'rows=1');
select t.assert('correction preserves original clock-in and records corrector', (select original_clock_in is not null and corrected_by=t.uid('supA') and correction_reason like 'Gate log%' from public.attendance where employee_id=t.uid('empGuard2A') and shift_id=t.uid('NOW2')));
select t.expect('mark-missed refused before grace period','supA',format($$select public.attendance_mark_missed(%L,%L,'no show')$$,t.uid('NOW2'),t.uid('empGuard2A')),'err');
insert into public.shifts(id,tenant_id,site_id,starts_at,ends_at) values (t.uid('PAST'),t.uid('tenantA'),t.uid('siteA1'),now()-interval '3 hours',now()+interval '5 hours');
insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (t.uid('tenantA'),t.uid('PAST'),t.uid('empInactiveA'));
insert into public.employees(id,tenant_id,employee_number,full_name,employment_status) values (t.uid('empOff'),t.uid('tenantA'),'A800','Left Co','inactive');
select t.expect('inactive employees cannot be rostered','supA',format($$insert into public.shift_assignments(tenant_id,shift_id,employee_id) values (%L,%L,%L)$$,t.uid('tenantA'),t.uid('S4'),t.uid('empOff')),'err');
select t.assert('reconciliation: assigned guard with no clock-in is "missing"', (select state='missing' from public.v_attendance_reconciliation where shift_id=t.uid('PAST')));
select t.assert('reconciliation: late arrival state', (select state='late' from public.v_attendance_reconciliation where shift_id=t.uid('NOW1')));
select t.assert('reconciliation: future shift is upcoming', (select state='upcoming' from public.v_attendance_reconciliation where shift_id=t.uid('S1') limit 1));
select t.expect('supervisor records missed shift','supA',format($$select public.attendance_mark_missed(%L,%L,'no show, phoned')$$,t.uid('PAST'),t.uid('empInactiveA')),'rows=1');
select t.expect('analytics view returns the caller tenant only','adminA',$$select * from public.v_operational_analytics$$,'rows=1');
select t.expect('client user sees no analytics','clientUserA1',$$select * from public.v_operational_analytics$$,'rows=0');

-- ---------------------------------------------------------------- incidents + occurrence book
select t.expect('guard reports incident','guardA',format($$insert into public.incidents(id,tenant_id,site_id,reported_by,title,description,severity,category) values (%L,%L,%L,%L,'Break-in attempt','Fence cut','high','security')$$,t.uid('incLife'),t.uid('tenantA'),t.uid('siteA1'),t.uid('guardA')),'rows=1');
select t.assert('reference number generated per tenant', (select reference_no ~ '^INC-[0-9]{4}-[0-9]{6}$' from public.incidents where id=t.uid('incLife')));
select t.assert('reference numbers unique per tenant', (select count(*)=count(distinct reference_no) from public.incidents where tenant_id=t.uid('tenantA')));
select t.assert('reported event + supervisor notification created', exists(select 1 from public.incident_events where incident_id=t.uid('incLife') and event_type='reported') and exists(select 1 from public.notifications where entity_id=t.uid('incLife') and recipient_user_id=t.uid('supA') and severity='critical'));
select t.assert('notification not leaked to other tenant', not exists(select 1 from public.notifications where entity_id=t.uid('incLife') and tenant_id<>t.uid('tenantA')));
select t.expect('guard cannot transition incident','guardA',format($$select public.incident_transition(%L,'under_review')$$,t.uid('incLife')),'err');
select t.expect('supervisor starts review','supA',format($$select public.incident_transition(%L,'under_review','looking into it')$$,t.uid('incLife')),'rows=1');
select t.assert('first response timestamp set', (select first_response_at is not null from public.incidents where id=t.uid('incLife')));
select t.expect('assign requires supervisor-level assignee','supA',format($$select public.incident_assign(%L,%L)$$,t.uid('incLife'),t.uid('guardA')),'err');
select t.expect('supervisor assigns investigator','supA',format($$select public.incident_assign(%L,%L)$$,t.uid('incLife'),t.uid('supA')),'rows=1');
select t.expect('investigation note','supA',format($$select public.incident_add_event(%L,'investigation_note','CCTV reviewed')$$,t.uid('incLife')),'rows=1');
select t.expect('corrective action','supA',format($$select public.incident_add_event(%L,'corrective_action','Fence repaired')$$,t.uid('incLife')),'rows=1');
select t.expect('reporter attaches evidence in correct folder','guardA',format($$select public.incident_add_event(%L,'evidence_added',null,'%s/incidents/%s/p1.png')$$,t.uid('incLife'),t.uid('tenantA'),t.uid('incLife')),'rows=1');
select t.expect('evidence path in another tenant folder rejected','guardA',format($$select public.incident_add_event(%L,'evidence_added',null,'%s/incidents/%s/p1.png')$$,t.uid('incLife'),t.uid('tenantB'),t.uid('incLife')),'err');
select t.expect('guard cannot write investigation notes','guardA',format($$select public.incident_add_event(%L,'investigation_note','x note')$$,t.uid('incLife')),'err');
select t.expect('resolve needs a resolution','supA',format($$select public.incident_transition(%L,'resolved','done')$$,t.uid('incLife')),'err');
select t.expect('supervisor resolves','supA',format($$select public.incident_transition(%L,'resolved','done','Perimeter secured, SAPS case opened')$$,t.uid('incLife')),'rows=1');
select t.expect('site supervisor cannot close (management approval)','supA',format($$select public.incident_transition(%L,'closed')$$,t.uid('incLife')),'err');
select t.expect('operations manager closes','opsA',format($$select public.incident_transition(%L,'closed','approved')$$,t.uid('incLife')),'rows=1');
select t.expect('closed incident is terminal','opsA',format($$select public.incident_transition(%L,'under_review')$$,t.uid('incLife')),'err');
select t.expect('closed incident rejects new notes','supA',format($$select public.incident_add_event(%L,'investigation_note','late note')$$,t.uid('incLife')),'err');
select t.expect('other tenant cannot transition','adminB',format($$select public.incident_transition(%L,'under_review')$$,t.uid('incLife')),'err');
select t.assert('full history recorded in order', (select count(*)>=7 and bool_and(actor_user_id is not null) from public.incident_events where incident_id=t.uid('incLife')));
select t.assert('reporter notified of closure', exists(select 1 from public.notifications where entity_id=t.uid('incLife') and recipient_user_id=t.uid('guardA') and type='incident_closed'));
select t.expect('incident history is append-only (even for service)','service',format($$delete from public.incident_events where incident_id=%L$$,t.uid('incLife')),'err');
-- client sees status history only, never internal notes
update public.sites set client_id=t.uid('clientA1') where id=t.uid('siteA1');
select t.expect('client cannot read investigation notes','clientUserA1',format($$select * from public.incident_events where incident_id=%L and event_type in ('investigation_note','corrective_action')$$,t.uid('incLife')),'rows=0');
select t.expect('client can read status history','clientUserA1',format($$select * from public.incident_events where incident_id=%L and event_type in ('reported','status_change')$$,t.uid('incLife')),'rows>0');
select t.expect('client A2 cannot read A1 incident history','clientAdminA2',format($$select * from public.incident_events where incident_id=%L$$,t.uid('incLife')),'rows=0');
-- SLA from contractual targets
insert into public.clients(id,tenant_id,name) values (t.uid('clientSLA'),t.uid('tenantA'),'SLA Client') on conflict do nothing;
insert into public.contracts(id,tenant_id,client_id,contract_number,start_date,sla_incident_response_minutes) values (t.uid('k1'),t.uid('tenantA'),t.uid('clientA1'),'C-1',current_date-30,1);
update public.sites set contract_id=t.uid('k1') where id=t.uid('siteA1');
update public.incidents set created_at=now()-interval '1 hour' where id=t.uid('incA1');
select t.assert('SLA breach computed from configured contract target', (select response_breached from public.v_incident_sla where incident_id=t.uid('incA1')));
select t.assert('no SLA verdict when no contract target is configured', (select response_breached is null from public.v_incident_sla where incident_id=t.uid('incA2')));
-- occurrence book
select t.expect('guard writes OB entry at own site','guardA',format($$select public.ob_add_entry(%L,'Shift handover complete','handover')$$,t.uid('siteA1')),'rows=1');
select t.expect('guard cannot write OB at another site','guardA',format($$select public.ob_add_entry(%L,'x')$$,t.uid('siteA2')),'err');
select t.expect('supervisor writes second OB entry','supA',format($$select public.ob_add_entry(%L,'Patrol team arrived','general')$$,t.uid('siteA1')),'rows=1');
select t.expect('future-dated entries rejected','supA',format($$select public.ob_add_entry(%L,'x','general',null,null,now()+interval '1 day')$$,t.uid('siteA1')),'err');
select t.assert('OB entries sequentially numbered and hash-chained', (select array_agg(entry_no order by entry_no)=array[1,2]::bigint[] and (array_agg(prev_hash order by entry_no))[2]=(array_agg(entry_hash order by entry_no))[1] from public.occurrence_book_entries where site_id=t.uid('siteA1')));
select t.assert('chain verifies clean', t.scalar('supA',format($$select public.ob_verify_chain(%L)$$,t.uid('siteA1')))='0');
select t.expect('OB entries cannot be edited','adminA',$$update public.occurrence_book_entries set body='tamper'$$,'err');
do $do$ begin
  alter table public.occurrence_book_entries disable trigger vimba_append_only; update public.occurrence_book_entries set body='tampered' where entry_no=1 and site_id=t.uid('siteA1'); alter table public.occurrence_book_entries enable trigger vimba_append_only;
  if t.scalar('supA',format($$select public.ob_verify_chain(%L)$$,t.uid('siteA1')))='0' then raise exception 'FAIL tampering with OB went undetected'; end if;
  raise notice 'PASS tampering with an OB entry is detected by chain verification'; end $do$;

-- ---------------------------------------------------------------- patrols
insert into public.patrol_routes(id,tenant_id,site_id,name) values (t.uid('route1'),t.uid('tenantA'),t.uid('siteA1'),'Perimeter');
insert into public.patrol_checkpoints(id,tenant_id,route_id,name,sequence_no,verification_type,latitude,longitude,radius_m) values (t.uid('cp1'),t.uid('tenantA'),t.uid('route1'),'Gate',1,'gps',-26.2041,28.0473,50);
insert into public.patrol_checkpoints(id,tenant_id,route_id,name,sequence_no,verification_type,qr_secret_hash,expected_offset_minutes,grace_minutes) values (t.uid('cp2'),t.uid('tenantA'),t.uid('route1'),'Generator',2,'qr','x',0,0);
select t.expect('supervisor sets QR token (hash stored, token not)','supA',format($$select public.patrol_set_checkpoint_qr(%L,'qr-secret-token-0001')$$,t.uid('cp2')),'rows=1');
select t.assert('plaintext QR token never stored', (select qr_secret_hash=encode(sha256('qr-secret-token-0001'::bytea),'hex') from public.patrol_checkpoints where id=t.uid('cp2')));
select t.expect('guard cannot create patrol runs directly','guardA',format($$insert into public.patrol_runs(tenant_id,route_id,employee_id,status) values (%L,%L,%L,'completed')$$,t.uid('tenantA'),t.uid('route1'),t.uid('empGuardA')),'err');
select t.expect('supervisor assigns patrol','supA',format($$select public.patrol_assign(%L,%L,now(),now()+interval '2 hours')$$,t.uid('route1'),t.uid('empGuardA')),'rows=1');
select t.assert('assigned run is scheduled, not completed', (select status='scheduled' and started_at is null from public.patrol_runs where route_id=t.uid('route1')));
select t.expect('another guard cannot start my patrol','guard2A',format($$select public.patrol_start(%L)$$,(select id from public.patrol_runs where route_id=t.uid('route1'))),'err');
select t.expect('scanning before start rejected','guardA',format($$select public.patrol_record_scan(%L,%L,gen_random_uuid(),now(),'gps',-26.2041,28.0473,5)$$,(select id from public.patrol_runs where route_id=t.uid('route1')),t.uid('cp1')),'err');
select t.expect('guard starts patrol','guardA',format($$select public.patrol_start(%L)$$,(select id from public.patrol_runs where route_id=t.uid('route1'))),'rows=1');
select t.expect('GPS scan far away is recorded but unverified','guardA',format($$select public.patrol_record_scan(%L,%L,%L,now(),'gps',-26.3,28.2,5)$$,(select id from public.patrol_runs where route_id=t.uid('route1')),t.uid('cp1'),t.uid('ev1')),'rows=1');
select t.assert('far GPS scan not verified', (select not verified and exception_reason like '%outside_radius%' from public.patrol_checkpoint_events where client_event_id=t.uid('ev1')));
select t.expect('GPS scan at checkpoint verified','guardA',format($$select public.patrol_record_scan(%L,%L,%L,now()-interval '1 minute','gps',-26.20411,28.04731,8,null,'%s/patrols/p.jpg')$$,(select id from public.patrol_runs where route_id=t.uid('route1')),t.uid('cp1'),t.uid('ev2'),t.uid('tenantA')),'rows=1');
select t.assert('near GPS scan verified with server receipt time', (select verified and distance_m<50 and received_at>=observed_at from public.patrol_checkpoint_events where client_event_id=t.uid('ev2')));
select t.expect('offline replay of same event id is idempotent','guardA',format($$select public.patrol_record_scan(%L,%L,%L,now(),'gps',-26.20411,28.04731,8)$$,(select id from public.patrol_runs where route_id=t.uid('route1')),t.uid('cp1'),t.uid('ev2')),'rows=1');
select t.assert('replay created no duplicate', (select count(*)=1 from public.patrol_checkpoint_events where client_event_id=t.uid('ev2')));
select t.expect('wrong QR token recorded unverified','guardA',format($$select public.patrol_record_scan(%L,%L,%L,now(),'qr',null,null,null,'guessed-token-123456')$$,(select id from public.patrol_runs where route_id=t.uid('route1')),t.uid('cp2'),t.uid('ev3')),'rows=1');
select t.assert('wrong QR not verified', (select not verified from public.patrol_checkpoint_events where client_event_id=t.uid('ev3')));
select t.expect('evidence path in other tenant rejected','guardA',format($$select public.patrol_record_scan(%L,%L,gen_random_uuid(),now(),'gps',-26.2041,28.0473,5,null,'%s/patrols/x.jpg')$$,(select id from public.patrol_runs where route_id=t.uid('route1')),t.uid('cp1'),t.uid('tenantB')),'err');
select t.expect('patrol completes with exception','guardA',format($$select public.patrol_complete(%L)$$,(select id from public.patrol_runs where route_id=t.uid('route1'))),'rows=1');
select t.assert('missed mandatory checkpoint detected', (select status='completed_with_exceptions' and missed_checkpoints=1 and completed_at is not null from public.patrol_runs where route_id=t.uid('route1')));
select t.assert('status view lists verified and missed checkpoints', (select count(*) filter (where state='verified')=1 and count(*) filter (where state='missed')=1 from public.v_patrol_checkpoint_status where run_id=(select id from public.patrol_runs where route_id=t.uid('route1'))));
select t.expect('scans after completion rejected','guardA',format($$select public.patrol_record_scan(%L,%L,gen_random_uuid(),now(),'qr',null,null,null,'qr-secret-token-0001')$$,(select id from public.patrol_runs where route_id=t.uid('route1')),t.uid('cp2')),'err');
select t.expect('guard cannot review patrol','guardA',format($$select public.patrol_review(%L,'ok')$$,(select id from public.patrol_runs where route_id=t.uid('route1'))),'err');
select t.expect('supervisor reviews patrol','supA',format($$select public.patrol_review(%L,'Generator checkpoint missed - counselled')$$,(select id from public.patrol_runs where route_id=t.uid('route1'))),'rows=1');
select t.expect('other tenant cannot assign my route','adminB',format($$select public.patrol_assign(%L,%L,now())$$,t.uid('route1'),t.uid('empGuardB')),'err');
select t.expect('guard reads own patrol events only','guard2A',$$select * from public.patrol_checkpoint_events$$,'rows=0');
select t.expect('client reads patrol evidence for its own site','clientUserA1',$$select * from public.patrol_checkpoint_events$$,'rows>0');
select t.expect('other client cannot read that evidence','clientAdminA2',$$select * from public.patrol_checkpoint_events$$,'rows=0');

-- ---------------------------------------------------------------- compliance
insert into public.compliance_requirements(id,tenant_id,name,document_type,applies_to,warning_days) values (t.uid('req1'),t.uid('tenantA'),'Security registration','registration','employee',30);
select t.expect('requirements are admin/compliance managed (hr cannot)','hrA',format($$insert into public.compliance_requirements(tenant_id,name,document_type,applies_to) values (%L,'x','y','employee')$$,t.uid('tenantA')),'err');
select t.assert('every active employee is initially a gap (missing)', (select count(*)=(select count(*) from public.employees where tenant_id=t.uid('tenantA') and employment_status='active') and bool_and(gap='missing') from public.v_compliance_gaps where requirement_id=t.uid('req1')));
select t.expect('compliance officer records document','complianceA',format($$insert into public.compliance_items(id,tenant_id,employee_id,requirement_id,subject_name,document_type,issue_date,expiry_date) values (%L,%L,%L,%L,'Guard A','registration',current_date-300,current_date+20)$$,t.uid('ci1'),t.uid('tenantA'),t.uid('empGuardA'),t.uid('req1')),'rows=1');
select t.assert('document expiring within warning window flagged', (select effective_status='expiring' and days_to_expiry=20 from public.v_compliance_status where id=t.uid('ci1')));
select t.assert('unverified document still counts as a gap', (select gap='unverified' from public.v_compliance_gaps where subject_id=t.uid('empGuardA') and requirement_id=t.uid('req1')));
select t.expect('guard cannot verify documents','guardA',format($$select public.compliance_verify(%L,true)$$,t.uid('ci1')),'err');
select t.expect('hr cannot verify documents','hrA',format($$select public.compliance_verify(%L,true)$$,t.uid('ci1')),'err');
select t.expect('rejection requires reason','complianceA',format($$select public.compliance_verify(%L,false)$$,t.uid('ci1')),'err');
select t.expect('compliance officer verifies','complianceA',format($$select public.compliance_verify(%L,true,'sighted original')$$,t.uid('ci1')),'rows=1');
select t.assert('verified in-date document clears the gap', not exists(select 1 from public.v_compliance_gaps where subject_id=t.uid('empGuardA') and requirement_id=t.uid('req1')));
select t.expect('expiry notifications generated for compliance/admin','complianceA',$$select public.compliance_generate_expiry_notifications()$$,'rows=1');
select t.assert('expiry notification delivered tenant-scoped, de-duplicated', (select count(*)>=2 and bool_and(tenant_id=t.uid('tenantA')) from public.notifications where type='compliance_expiry' and entity_id=t.uid('ci1')) and t.scalar('complianceA',$$select public.compliance_generate_expiry_notifications()$$)='0');
select t.expect('guard cannot trigger notification run','guardA',$$select public.compliance_generate_expiry_notifications()$$,'err');
select t.expect('renewal records new period and supersedes old','complianceA',format($$select public.compliance_renew(%L,current_date,current_date+365,'REG-2',null)$$,t.uid('ci1')),'rows=1');
select t.assert('old record superseded, new pending verification', (select superseded_by is not null from public.compliance_items where id=t.uid('ci1')) and exists(select 1 from public.compliance_items where document_number='REG-2' and verification_status='pending'));
select t.expect('double renewal rejected','complianceA',format($$select public.compliance_renew(%L,current_date,current_date+365)$$,t.uid('ci1')),'err');
select t.assert('history retained (old + new both stored)', (select count(*)=2 from public.compliance_items where employee_id=t.uid('empGuardA')));
update public.compliance_items set issue_date=current_date-400, expiry_date=current_date-1 where document_number='REG-2';
select t.assert('expired document detected live (not stale stored status)', (select effective_status='expired' from public.v_compliance_status where document_number='REG-2'));
select t.expect('renewal storage path must be inside own tenant','complianceA',format($$select public.compliance_renew((select id from public.compliance_items where document_number='REG-2'),current_date,current_date+10,'R3','%s/employees/x.pdf')$$,t.uid('tenantB')),'err');
select t.expect('client cannot read compliance views','clientUserA1',$$select * from public.v_compliance_status$$,'rows=0');

-- ---------------------------------------------------------------- notifications
select t.assert('unread count visible to recipient', t.scalar('supA',$$select count(*)::text from public.notifications where read_at is null$$)::int > 0);
select t.expect('mark all read','supA',$$select public.notifications_mark_all_read()$$,'rows=1');
select t.assert('mark all read only affects caller', t.scalar('supA',$$select count(*)::text from public.notifications where read_at is null$$)='0' and exists(select 1 from public.notifications where recipient_user_id=t.uid('opsA') and read_at is null));

-- ---------------------------------------------------------------- leave decisions
select t.expect('guard requests leave (pending)','guardA',format($$insert into public.leave_requests(id,tenant_id,employee_id,leave_type_id,start_date,end_date) values (%L,%L,%L,%L,current_date+60,current_date+62)$$,t.uid('lv2'),t.uid('tenantA'),t.uid('empGuardA'),t.uid('lt')),'rows=1');
select t.expect('guard cannot self-approve leave','guardA',format($$update public.leave_requests set status='approved' where id=%L$$,t.uid('lv2')),'rows=0');
select t.expect('guard cannot submit pre-approved leave','guardA',format($$insert into public.leave_requests(tenant_id,employee_id,leave_type_id,start_date,end_date,status) values (%L,%L,%L,current_date+70,current_date+71,'approved')$$,t.uid('tenantA'),t.uid('empGuardA'),t.uid('lt')),'err');
select t.expect('supervisor approves leave','supA',format($$update public.leave_requests set status='approved' where id=%L$$,t.uid('lv2')),'rows=1');
select t.assert('reviewer stamped server-side and employee notified', (select reviewed_by=t.uid('supA') and reviewed_at is not null from public.leave_requests where id=t.uid('lv2')) and exists(select 1 from public.notifications where entity_id=t.uid('lv2') and recipient_user_id=t.uid('guardA')));
select t.expect('decided leave cannot be flipped','supA',format($$update public.leave_requests set status='rejected' where id=%L$$,t.uid('lv2')),'err');

-- ---------------------------------------------------------------- workforce lifecycle + onboarding
select t.assert('hire recorded in employment history', exists(select 1 from public.employment_history where employee_id=(select id from public.employees where employee_number='A900') and event_type='hired'));
select t.expect('next-of-kin hidden from supervisors','supA',$$select * from public.employee_next_of_kin$$,'rows=0');
select t.expect('hr records next-of-kin','hrA',format($$insert into public.employee_next_of_kin(tenant_id,employee_id,full_name,relationship,phone) values (%L,%L,'Jane Doe','spouse','0820000000')$$,t.uid('tenantA'),t.uid('empGuardA')),'rows=1');
select t.expect('employee can read own next-of-kin','guardA',$$select * from public.employee_next_of_kin$$,'rows=1');
select t.expect('other guard cannot read it','guard2A',$$select * from public.employee_next_of_kin$$,'rows=0');
select t.expect('guard cannot offboard','guardA',format($$select public.employee_offboard(%L,current_date,'x')$$,t.uid('empRelief')),'err');
select t.expect('hr offboards employee','hrA',format($$select public.employee_offboard(%L,current_date,'resigned')$$,t.uid('empRelief')),'rows=1');
select t.assert('offboard deactivates, cancels future assignments, writes history', (select employment_status='inactive' and onboarding_status='offboarded' from public.employees where id=t.uid('empRelief')) and not exists(select 1 from public.shift_assignments sa join public.shifts s on s.id=sa.shift_id where sa.employee_id=t.uid('empRelief') and sa.assignment_status='assigned' and s.starts_at>now()) and exists(select 1 from public.employment_history where employee_id=t.uid('empRelief') and event_type='terminated'));
select t.expect('other tenant cannot offboard','adminB',format($$select public.employee_offboard(%L,current_date,'x')$$,t.uid('empGuardA')),'err');
select t.expect('tenant creation is service-role only','adminA',$$select public.platform_create_tenant('Rogue Co')$$,'err');
select t.expect('platform_owner cannot create tenants through the API either','platformOwner',$$select public.platform_create_tenant('Rogue Co')$$,'err');
select t.expect('service role onboards a company','service',$$select public.platform_create_tenant('Charlie Security','Africa/Johannesburg',null)$$,'rows=1');
select t.expect('invalid timezone rejected','service',$$select public.platform_create_tenant('Delta','Mars/Olympus')$$,'err');
select t.assert('onboarded tenant is isolated: tenant A admin cannot see it', t.scalar('adminA',$$select count(*)::text from public.tenants where name='Charlie Security'$$)='0');
