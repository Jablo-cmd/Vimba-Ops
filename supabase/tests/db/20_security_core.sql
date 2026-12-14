-- Security boundary tests: executed as the real `authenticated`/`anon` roles against real RLS, grants, triggers and RPCs.
select t.expect('guard cannot self-promote to administrator','guardA',format($$update public.profiles set role='administrator' where user_id=%L$$,t.uid('guardA')),'err');
select t.expect('guard cannot self-promote to platform_owner','guardA',format($$update public.profiles set role='platform_owner' where user_id=%L$$,t.uid('guardA')),'err');
select t.expect('administrator cannot self-promote to platform_owner (direct)','adminA',format($$update public.profiles set role='platform_owner' where user_id=%L$$,t.uid('adminA')),'err');
select t.expect('hr cannot self-promote to administrator (direct)','hrA',format($$update public.profiles set role='administrator' where user_id=%L$$,t.uid('hrA')),'err');
select t.expect('hr cannot promote another user directly','hrA',format($$update public.profiles set role='administrator' where user_id=%L$$,t.uid('guardA')),'err');
select t.expect('user cannot change own tenant','guardA',format($$update public.profiles set tenant_id=%L where user_id=%L$$,t.uid('tenantB'),t.uid('guardA')),'err');
select t.expect('admin cannot move a user to another tenant directly','adminA',format($$update public.profiles set tenant_id=%L where user_id=%L$$,t.uid('tenantB'),t.uid('guardA')),'err');
select t.expect('user cannot change own status','inactiveA',format($$update public.profiles set status='active' where user_id=%L$$,t.uid('inactiveA')),'err');
select t.expect('user cannot reactivate self via employee link','guardA',format($$update public.profiles set employee_id=%L where user_id=%L$$,t.uid('empGuard2A'),t.uid('guardA')),'err');
select t.expect('user cannot insert a profile','guardA',format($$insert into public.profiles(user_id,role,status) values (gen_random_uuid(),'platform_owner','active')$$),'err');
select t.expect('user can edit own display name','guardA',format($$update public.profiles set full_name='Guard Renamed' where user_id=%L$$,t.uid('guardA')),'rows=1');
select t.expect('user cannot edit another user display name','guardA',format($$update public.profiles set full_name='x' where user_id=%L$$,t.uid('guard2A')),'rows=0');
-- controlled RPCs
select t.expect('hr cannot grant administrator via RPC','hrA',format($$select public.admin_update_profile(%L,'administrator')$$,t.uid('guardA')),'err');
select t.expect('hr cannot grant platform_owner via RPC','hrA',format($$select public.admin_update_profile(%L,'platform_owner')$$,t.uid('guardA')),'err');
select t.expect('hr cannot modify an administrator','hrA',format($$select public.admin_update_profile(%L,'guard')$$,t.uid('adminA')),'err');
select t.expect('hr may assign site_supervisor to a guard','hrA',format($$select public.admin_update_profile(%L,'site_supervisor')$$,t.uid('guard2A')),'rows=1');
select t.expect('hr may restore guard role (site_supervisor -> guard)','hrA',format($$select public.admin_update_profile(%L,'guard')$$,t.uid('guard2A')),'rows=1');
select t.expect('admin cannot assign platform_owner','adminA',format($$select public.admin_update_profile(%L,'platform_owner')$$,t.uid('guardA')),'err');
select t.expect('admin cannot assign super_administrator','adminA',format($$select public.admin_update_profile(%L,'super_administrator')$$,t.uid('guardA')),'err');
select t.expect('admin cannot change own role via RPC','adminA',format($$select public.admin_update_profile(%L,'guard')$$,t.uid('adminA')),'err');
select t.expect('admin cannot touch other tenant user via RPC','adminA',format($$select public.admin_update_profile(%L,'guard')$$,t.uid('guardB')),'err');
select t.expect('admin cannot modify a platform_owner','adminA',format($$select public.admin_update_profile(%L,'guard')$$,t.uid('platformOwner')),'err');
select t.expect('admin may assign operations_manager','adminA',format($$select public.admin_update_profile(%L,'operations_manager')$$,t.uid('financeA')),'rows=1');
select t.expect('admin may restore role after test','adminA',format($$select public.admin_update_profile(%L,'finance')$$,t.uid('financeA')),'rows=1');
select t.expect('client link must belong to the same tenant (cross-tenant client)','adminA',format($$select public.admin_update_profile(%L,'client_user',null,null,%L,false,true)$$,t.uid('guardA'),t.uid('clientB1')),'err');
select t.expect('guard cannot call admin_update_profile','guardA',format($$select public.admin_update_profile(%L,'guard')$$,t.uid('guard2A')),'err');
select t.expect('anon cannot call admin_update_profile','anon',format($$select public.admin_update_profile(%L,'guard')$$,t.uid('guard2A')),'err');
select t.expect('authenticated cannot call platform_provision_profile','adminA',format($$select public.platform_provision_profile(%L,%L,'platform_owner')$$,t.uid('guardA'),t.uid('tenantA')),'err');
select t.expect('platform_owner cannot call provisioning as a normal user either','platformOwner',format($$select public.platform_provision_profile(%L,%L,'platform_owner')$$,t.uid('guardA'),t.uid('tenantA')),'err');
select t.expect('service_role can provision (trusted path)','service',format($$select public.platform_provision_profile(%L,%L,'guard','active',null,%L)$$,t.uid('guardA'),t.uid('tenantA'),t.uid('empGuardA')),'rows=1');

-- concurrent escalation: two sessions racing is serialised by FOR UPDATE on target + FOR SHARE on caller;
-- the invariant is tested structurally: after all attempts no unauthorised platform role exists.
select t.assert('no tenant user holds a platform role', (select count(*)=0 from public.profiles where role in ('platform_owner','super_administrator') and user_id<>t.uid('platformOwner')));

-- tenant isolation: reads / inserts / updates / deletes
select t.expect('tenant A admin cannot read tenant B clients','adminA',format($$select * from public.clients where tenant_id=%L$$,t.uid('tenantB')),'rows=0');
select t.expect('tenant A admin cannot read tenant B incidents','adminA',format($$select * from public.incidents where id=%L$$,t.uid('incB1')),'rows=0');
select t.expect('tenant A admin cannot read tenant B profiles','adminA',format($$select * from public.profiles where tenant_id=%L$$,t.uid('tenantB')),'rows=0');
select t.expect('tenant A admin cannot read tenant B employees','adminA',format($$select * from public.employees where tenant_id=%L$$,t.uid('tenantB')),'rows=0');
select t.expect('cross-tenant insert denied (client)','adminA',format($$insert into public.clients(tenant_id,name) values (%L,'evil')$$,t.uid('tenantB')),'err');
select t.expect('cross-tenant insert denied (site)','adminA',format($$insert into public.sites(tenant_id,name) values (%L,'evil')$$,t.uid('tenantB')),'err');
select t.expect('cross-tenant update affects nothing','adminA',format($$update public.clients set name='pwned' where id=%L$$,t.uid('clientB1')),'rows=0');
select t.expect('cross-tenant delete affects nothing','adminA',format($$delete from public.clients where id=%L$$,t.uid('clientB1')),'rows=0');
select t.expect('cannot re-parent own row to another tenant','adminA',format($$update public.clients set tenant_id=%L where id=%L$$,t.uid('tenantB'),t.uid('clientA1')),'err');
select t.expect('nested relation: site in tenant A cannot reference tenant B client','adminA',format($$insert into public.sites(tenant_id,client_id,name) values (%L,%L,'x')$$,t.uid('tenantA'),t.uid('clientB1')),'err');
select t.expect('nested relation: shift cannot reference other tenant site','adminA',format($$insert into public.shifts(tenant_id,site_id,starts_at,ends_at) values (%L,%L,now(),now()+interval '8 hours')$$,t.uid('tenantA'),t.uid('siteB1')),'err');
select t.expect('nested relation: assignment cannot bind other tenant employee','adminA',format($$insert into public.shift_assignments(tenant_id,shift_id,employee_id) select %L,id,%L from public.shifts limit 1$$,t.uid('tenantA'),t.uid('empGuardB')),'rows=0');
select t.expect('nested relation: incident cannot reference other tenant site','guardA',format($$insert into public.incidents(tenant_id,site_id,reported_by,title,description,severity) values (%L,%L,%L,'x','y','low')$$,t.uid('tenantA'),t.uid('siteB1'),t.uid('guardA')),'err');
select t.expect('platform_owner can read across tenants (intended)','platformOwner',$$select * from public.clients$$,'rows>0');

-- role matrix: write authority inside the tenant
select t.expect('site_supervisor cannot create clients','supA',format($$insert into public.clients(tenant_id,name) values (%L,'x')$$,t.uid('tenantA')),'err');
select t.expect('guard cannot create clients','guardA',format($$insert into public.clients(tenant_id,name) values (%L,'x')$$,t.uid('tenantA')),'err');
select t.expect('hr cannot create sites','hrA',format($$insert into public.sites(tenant_id,name) values (%L,'x')$$,t.uid('tenantA')),'err');
select t.expect('operations_manager can create clients','opsA',format($$insert into public.clients(tenant_id,name) values (%L,'Ops client')$$,t.uid('tenantA')),'rows=1');
select t.expect('operations_manager cannot delete clients (admin only)','opsA',format($$delete from public.clients where name='Ops client'$$),'rows=0');
select t.expect('administrator can delete clients','adminA',format($$delete from public.clients where name='Ops client'$$),'rows=1');
select t.expect('hr can register employees','hrA',format($$insert into public.employees(tenant_id,employee_number,full_name) values (%L,'A900','New Hire')$$,t.uid('tenantA')),'rows=1');
select t.expect('finance cannot register employees','financeA',format($$insert into public.employees(tenant_id,employee_number,full_name) values (%L,'A901','x')$$,t.uid('tenantA')),'err');
select t.expect('guard cannot read other employees','guardA',$$select * from public.employees where employee_number='A002'$$,'rows=0');
select t.expect('guard can read own employee record','guardA',$$select * from public.employees where employee_number='A001'$$,'rows=1');
select t.expect('guard sees only own tenant site','guardA',$$select * from public.sites$$,'rows=1');

-- attendance cannot be written directly (server-side RPC only)
select t.expect('guard cannot insert attendance directly','guardA',format($$insert into public.attendance(tenant_id,employee_id,attendance_date,clock_in,status) values (%L,%L,current_date+1,now(),'on_duty')$$,t.uid('tenantA'),t.uid('empGuardA')),'err');
select t.expect('guard cannot edit attendance directly','guardA',format($$update public.attendance set status='on_duty' where id=%L$$,t.uid('attA')),'err');
select t.expect('supervisor cannot edit attendance directly','supA',format($$update public.attendance set clock_in=now() where id=%L$$,t.uid('attA')),'err');
select t.expect('guard reads only own attendance','guardA',$$select * from public.attendance$$,'rows=1');

-- incidents
select t.expect('guard can report an incident for own tenant','guardA',format($$insert into public.incidents(tenant_id,site_id,reported_by,title,description,severity) values (%L,%L,%L,'Gate','Door ajar','medium')$$,t.uid('tenantA'),t.uid('siteA1'),t.uid('guardA')),'rows=1');
select t.expect('guard cannot report as someone else','guardA',format($$insert into public.incidents(tenant_id,reported_by,title,description,severity) values (%L,%L,'x','y','low')$$,t.uid('tenantA'),t.uid('guard2A')),'err');
select t.expect('guard cannot create an already-closed incident','guardA',format($$insert into public.incidents(tenant_id,reported_by,title,description,severity,status) values (%L,%L,'x','y','low','closed')$$,t.uid('tenantA'),t.uid('guardA')),'err');
select t.expect('guard cannot update incidents directly','guardA',format($$update public.incidents set status='closed' where id=%L$$,t.uid('incA1')),'err');
select t.expect('guard sees only own incidents','guardA',$$select * from public.incidents$$,'rows=2');

-- client portal isolation (multiple clients in the same tenant)
select t.expect('client A1 sees its own site only','clientUserA1',$$select * from public.sites$$,'rows=1');
select t.expect('client A1 cannot see client A2 site','clientUserA1',format($$select * from public.sites where id=%L$$,t.uid('siteA2')),'rows=0');
select t.expect('client A1 sees only incidents at its own site (seed + the guard report above)','clientUserA1',$$select * from public.incidents$$,'rows=2');
select t.expect('client A1 cannot see A2 incident','clientUserA1',format($$select * from public.incidents where id=%L$$,t.uid('incA2')),'rows=0');
select t.expect('client A2 admin cannot see A1 incident','clientAdminA2',format($$select * from public.incidents where id=%L$$,t.uid('incA1')),'rows=0');
select t.expect('client cannot read other clients','clientUserA1',$$select * from public.clients$$,'rows=1');
select t.expect('client cannot read employees','clientUserA1',$$select * from public.employees$$,'rows=0');
select t.expect('client cannot read compliance','clientUserA1',$$select * from public.compliance_items$$,'rows=0');
select t.expect('client cannot create sites','clientAdminA2',format($$insert into public.sites(tenant_id,client_id,name) values (%L,%L,'x')$$,t.uid('tenantA'),t.uid('clientA2')),'err');
select t.expect('client cannot report incidents as guard path','clientUserA1',format($$insert into public.incidents(tenant_id,reported_by,title,description,severity) values (%L,%L,'x','y','low')$$,t.uid('tenantA'),t.uid('clientUserA1')),'err');
select t.expect('client cannot read audit log','clientUserA1',$$select * from public.audit_log$$,'rows=0');

-- inactive accounts get nothing
select t.expect('inactive account reads no sites','inactiveA',$$select * from public.sites$$,'rows=0');
select t.expect('inactive account reads no employees','inactiveA',$$select * from public.employees$$,'rows=0');
select t.expect('inactive account cannot report incidents','inactiveA',format($$insert into public.incidents(tenant_id,reported_by,title,description,severity) values (%L,%L,'x','y','low')$$,t.uid('tenantA'),t.uid('inactiveA')),'err');
select t.expect('anon reads nothing','anon',$$select * from public.sites$$,'err');

-- notifications
select t.expect('user reads own notifications only','guardA',$$select * from public.notifications$$,'rows=1');
select t.expect('user can mark own notification read','guardA',format($$update public.notifications set read_at=now() where id=%L$$,t.uid('notifA')),'rows=1');
select t.expect('user cannot mark others notification','guardA',format($$update public.notifications set read_at=now() where id=%L$$,t.uid('notifA2')),'rows=0');
select t.expect('user cannot rewrite notification text','guardA',format($$update public.notifications set title='phish' where id=%L$$,t.uid('notifA')),'err');
select t.expect('user cannot forge notifications','adminA',format($$insert into public.notifications(tenant_id,recipient_user_id,type,title,message) values (%L,%L,'x','t','m')$$,t.uid('tenantA'),t.uid('guardA')),'err');

-- audit trail
select t.assert('audit recorded the client insert with actor and tenant', exists(select 1 from public.audit_log where entity_type='clients' and action='INSERT' and actor_user_id=t.uid('opsA') and tenant_id=t.uid('tenantA') and new_data->>'name'='Ops client'));
select t.assert('audit recorded privileged profile change with before/after state', exists(select 1 from public.audit_log where entity_type='profiles' and action='UPDATE' and actor_user_id=t.uid('hrA') and old_data->>'role'='guard' and new_data->>'role'='site_supervisor'));
select t.assert('audit recorded actor role', exists(select 1 from public.audit_log where actor_role='administrator' and entity_type='clients' and action='DELETE'));
select t.expect('admin reads own tenant audit','adminA',$$select * from public.audit_log$$,'rows>0');
select t.expect('tenant B admin cannot see tenant A audit','adminB',format($$select * from public.audit_log where tenant_id=%L$$,t.uid('tenantA')),'rows=0');
select t.expect('guard cannot read audit','guardA',$$select * from public.audit_log$$,'rows=0');
select t.expect('admin cannot update audit','adminA',$$update public.audit_log set action='x'$$,'err');
select t.expect('admin cannot delete audit','adminA',$$delete from public.audit_log$$,'err');
select t.expect('admin cannot insert audit','adminA',format($$insert into public.audit_log(tenant_id,action,entity_type) values (%L,'x','y')$$,t.uid('tenantA')),'err');
select t.expect('admin cannot truncate audit','adminA',$$truncate public.audit_log$$,'err');
select t.expect('even the table owner cannot mutate audit rows','service',$$update public.audit_log set action='x'$$,'err');
do $$ begin begin update public.audit_log set action='x'; raise exception 'FAIL superuser update of audit_log succeeded'; exception when sqlstate '42501' then raise notice 'PASS superuser cannot rewrite audit_log'; end; end $$;

-- storage
insert into storage.buckets(id,name,public) values ('other','other',false) on conflict do nothing;
select t.expect('admin can upload to own tenant folder','adminA',format($$insert into storage.objects(bucket_id,name) values ('vimba-private-documents','%s/employees/doc.pdf')$$,t.uid('tenantA')),'rows=1');
select t.expect('admin cannot upload into another tenant folder','adminA',format($$insert into storage.objects(bucket_id,name) values ('vimba-private-documents','%s/employees/doc.pdf')$$,t.uid('tenantB')),'err');
select t.expect('malformed folder name denied','adminA',$$insert into storage.objects(bucket_id,name) values ('vimba-private-documents','not-a-uuid/doc.pdf')$$,'err');
select t.expect('guard can upload incident evidence in own tenant','guardA',format($$insert into storage.objects(bucket_id,name) values ('vimba-private-documents','%s/incidents/%s/photo.png')$$,t.uid('tenantA'),t.uid('incA1')),'rows=1');
select t.expect('guard can upload patrol evidence in own tenant','guardA',format($$insert into storage.objects(bucket_id,name) values ('vimba-private-documents','%s/patrols/%s/scan.png')$$,t.uid('tenantA'),t.uid('incA1')),'rows=1');
select t.expect('guard cannot upload to employee documents','guardA',format($$insert into storage.objects(bucket_id,name) values ('vimba-private-documents','%s/employees/x.pdf')$$,t.uid('tenantA')),'err');
select t.expect('client cannot read documents','clientUserA1',$$select * from storage.objects where bucket_id='vimba-private-documents'$$,'rows=0');
select t.expect('guard cannot read documents','guardA',$$select * from storage.objects where bucket_id='vimba-private-documents'$$,'rows=0');
select t.expect('tenant B admin cannot read tenant A documents','adminB',$$select * from storage.objects where bucket_id='vimba-private-documents'$$,'rows=0');
select t.expect('tenant A admin reads own documents','adminA',$$select * from storage.objects where bucket_id='vimba-private-documents'$$,'rows>0');
select t.assert('document bucket is private', (select not public from storage.buckets where id='vimba-private-documents'));

-- structural invariants
select t.assert('RLS enabled on every public table', not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity));
select t.assert('every SECURITY DEFINER function pins search_path', not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prosecdef and not exists(select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%')));
select t.assert('anon has no table privileges in public', not exists(select 1 from information_schema.role_table_grants where grantee='anon' and table_schema='public'));
select t.assert('anon cannot execute any public or private function (incl. via PUBLIC)', not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and has_function_privilege('anon',p.oid,'execute') and not exists(select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')));
-- live-state invariants (must hold both on an empty project and on a replica of the live project's state)
select t.assert('authenticated/anon hold no TRUNCATE, TRIGGER or REFERENCES on public tables', not exists(select 1 from information_schema.role_table_grants where grantee in ('anon','authenticated') and table_schema='public' and privilege_type in ('TRUNCATE','TRIGGER','REFERENCES')));
select t.assert('exactly one audit trigger per audited table (no legacy duplicates)', not exists(select 1 from pg_trigger g join pg_class c on c.oid=g.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not g.tgisinternal and g.tgname like '%audit%' and g.tgname<>'audit_log_no_truncate' and g.tgfoid::regproc::text like '%audit_row_change%' group by g.tgrelid having count(*)>1));
select t.assert('legacy notification triggers are gone (single notification per event)', not exists(select 1 from pg_trigger where tgname in ('incident_notify','assignment_notify','leave_notify') and not tgisinternal));
select t.assert('patrol_checkpoints has the pilot-scope columns', (select count(*) from information_schema.columns where table_schema='public' and table_name='patrol_checkpoints' and column_name in ('sequence_no','verification_type','radius_m','qr_secret_hash','mandatory'))=5);
select t.assert('patrol_checkpoint_events supports idempotent replay', exists(select 1 from pg_constraint where conrelid='public.patrol_checkpoint_events'::regclass and contype='u' and pg_get_constraintdef(oid) like '%tenant_id, client_event_id%'));
select t.expect('authenticated cannot TRUNCATE audit_log','adminA','truncate public.audit_log','err');
select t.expect('authenticated cannot TRUNCATE a business table','adminA','truncate public.incidents','err');
