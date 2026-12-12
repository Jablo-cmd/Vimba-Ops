-- Fixture world: two tenants, every role, two clients in tenant A.
\i supabase/tests/db/05_test_helpers.sql
insert into public.tenants(id,name) values (t.uid('tenantA'),'Alpha Security'),(t.uid('tenantB'),'Bravo Security');
insert into public.clients(id,tenant_id,name) values (t.uid('clientA1'),t.uid('tenantA'),'A Client 1'),(t.uid('clientA2'),t.uid('tenantA'),'A Client 2'),(t.uid('clientB1'),t.uid('tenantB'),'B Client 1');
insert into public.sites(id,tenant_id,client_id,name) values
 (t.uid('siteA1'),t.uid('tenantA'),t.uid('clientA1'),'Site A1'),(t.uid('siteA2'),t.uid('tenantA'),t.uid('clientA2'),'Site A2'),(t.uid('siteB1'),t.uid('tenantB'),t.uid('clientB1'),'Site B1');
insert into public.employees(id,tenant_id,employee_number,full_name,site_id) values
 (t.uid('empGuardA'),t.uid('tenantA'),'A001','Guard A',t.uid('siteA1')),(t.uid('empGuard2A'),t.uid('tenantA'),'A002','Guard A2',t.uid('siteA2')),
 (t.uid('empGuardB'),t.uid('tenantB'),'B001','Guard B',t.uid('siteB1')),(t.uid('empInactiveA'),t.uid('tenantA'),'A003','Inactive A',t.uid('siteA1'));
-- users -> handle_new_user trigger creates pending guard profiles (as in production)
insert into auth.users(id,email) select t.uid(n), n||'@test.local' from unnest(array['platformOwner','adminA','hrA','opsA','supA','financeA','complianceA','guardA','guard2A','inactiveA','clientUserA1','clientAdminA2','adminB','guardB']) n;
-- trusted provisioning (runs as superuser/definer path, exactly like service operations)
update public.profiles set tenant_id=null, role='platform_owner', status='active' where user_id=t.uid('platformOwner');
update public.profiles set tenant_id=t.uid('tenantA'), role='administrator', status='active' where user_id=t.uid('adminA');
update public.profiles set tenant_id=t.uid('tenantA'), role='hr', status='active' where user_id=t.uid('hrA');
update public.profiles set tenant_id=t.uid('tenantA'), role='operations_manager', status='active' where user_id=t.uid('opsA');
update public.profiles set tenant_id=t.uid('tenantA'), role='site_supervisor', status='active' where user_id=t.uid('supA');
update public.profiles set tenant_id=t.uid('tenantA'), role='finance', status='active' where user_id=t.uid('financeA');
update public.profiles set tenant_id=t.uid('tenantA'), role='compliance', status='active' where user_id=t.uid('complianceA');
update public.profiles set tenant_id=t.uid('tenantA'), role='guard', status='active', employee_id=t.uid('empGuardA') where user_id=t.uid('guardA');
update public.profiles set tenant_id=t.uid('tenantA'), role='guard', status='active', employee_id=t.uid('empGuard2A') where user_id=t.uid('guard2A');
update public.profiles set tenant_id=t.uid('tenantA'), role='guard', status='inactive', employee_id=t.uid('empInactiveA') where user_id=t.uid('inactiveA');
update public.profiles set tenant_id=t.uid('tenantA'), role='client_user', status='active', client_id=t.uid('clientA1') where user_id=t.uid('clientUserA1');
update public.profiles set tenant_id=t.uid('tenantA'), role='client_administrator', status='active', client_id=t.uid('clientA2') where user_id=t.uid('clientAdminA2');
update public.profiles set tenant_id=t.uid('tenantB'), role='administrator', status='active' where user_id=t.uid('adminB');
update public.profiles set tenant_id=t.uid('tenantB'), role='guard', status='active', employee_id=t.uid('empGuardB') where user_id=t.uid('guardB');
insert into public.incidents(id,tenant_id,site_id,reported_by,title,description,severity) values
 (t.uid('incA1'),t.uid('tenantA'),t.uid('siteA1'),t.uid('guardA'),'A1 incident','d','low'),
 (t.uid('incA2'),t.uid('tenantA'),t.uid('siteA2'),t.uid('guard2A'),'A2 incident','d','low'),
 (t.uid('incB1'),t.uid('tenantB'),t.uid('siteB1'),t.uid('guardB'),'B1 incident','d','low');
insert into public.notifications(id,tenant_id,recipient_user_id,title,message) values (t.uid('notifA'),t.uid('tenantA'),t.uid('guardA'),'n','m'),(t.uid('notifA2'),t.uid('tenantA'),t.uid('guard2A'),'n','m');
insert into public.attendance(id,tenant_id,employee_id,attendance_date) values (t.uid('attA'),t.uid('tenantA'),t.uid('empGuardA'),current_date),(t.uid('attA2'),t.uid('tenantA'),t.uid('empGuard2A'),current_date);
