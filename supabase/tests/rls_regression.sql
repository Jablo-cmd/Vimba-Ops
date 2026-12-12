-- Behavioural security tests. Run against a database that has every migration applied
-- (local Postgres with supabase/tests/shim.sql, or a disposable Supabase branch). Raises on the first failure.
-- usage: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_regression.sql
\set ON_ERROR_STOP on
begin;

create or replace function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text,''), true);
  perform set_config('request.jwt.claim.role', case when p_user is null then 'anon' else 'authenticated' end, true);
  execute case when p_user is null then 'set local role anon' else 'set local role authenticated' end;
end$$;
create or replace function pg_temp.back() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claim.sub','',true); end$$;
create or replace function pg_temp.expect_fail(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then return; end;
  raise exception 'EXPECTED FAILURE BUT SUCCEEDED: %', p_label;
end$$;
create or replace function pg_temp.expect(p_cond boolean, p_label text) returns void language plpgsql as $$
begin if not coalesce(p_cond,false) then raise exception 'ASSERTION FAILED: %', p_label; end if; end$$;

-- fixtures ---------------------------------------------------------------
insert into public.tenants(id,name) values('aaaaaaaa-0000-4000-8000-000000000001','Tenant A'),('bbbbbbbb-0000-4000-8000-000000000002','Tenant B');
insert into auth.users(id,email) select ('00000000-0000-4000-8000-0000000001'||lpad(i::text,2,'0'))::uuid,'u'||i||'@x.test' from generate_series(1,9) i;
-- 01 platform_owner(A) 02 administrator(A) 03 hr(A) 04 site_supervisor(A) 05 guard(A) 06 administrator(B) 07 client_user(A) 08 operations_manager(A) 09 compliance(A)
update public.profiles p set status='active',
  tenant_id=case when right(p.user_id::text,2)::int=6 then 'bbbbbbbb-0000-4000-8000-000000000002'::uuid else 'aaaaaaaa-0000-4000-8000-000000000001'::uuid end,
  role=(array['platform_owner','administrator','hr','site_supervisor','guard','administrator','client_user','operations_manager','compliance'])[right(p.user_id::text,2)::int]::public.app_role
 where p.user_id::text like '00000000-0000-4000-8000-0000000001%';
insert into public.clients(id,tenant_id,name) values('c0000000-0000-4000-8000-00000000000a','aaaaaaaa-0000-4000-8000-000000000001','Client A'),('c0000000-0000-4000-8000-00000000000b','bbbbbbbb-0000-4000-8000-000000000002','Client B');
insert into public.sites(id,tenant_id,name,client_id) values('50000000-0000-4000-8000-00000000000a','aaaaaaaa-0000-4000-8000-000000000001','Site A','c0000000-0000-4000-8000-00000000000a'),('50000000-0000-4000-8000-00000000000b','bbbbbbbb-0000-4000-8000-000000000002','Site B','c0000000-0000-4000-8000-00000000000b');
insert into public.employees(id,tenant_id,employee_number,full_name,site_id) values('e0000000-0000-4000-8000-00000000000a','aaaaaaaa-0000-4000-8000-000000000001','E1','Guard A','50000000-0000-4000-8000-00000000000a');
update public.profiles set employee_id='e0000000-0000-4000-8000-00000000000a' where user_id='00000000-0000-4000-8000-000000000105';

-- 1 anonymous access ------------------------------------------------------
select pg_temp.act_as(null);
select pg_temp.expect_fail('select count(*) from public.clients','anon cannot read clients');
select pg_temp.expect_fail('insert into public.clients(tenant_id,name) values(''aaaaaaaa-0000-4000-8000-000000000001'',''x'')','anon cannot insert');
select pg_temp.back();

-- 2 tenant isolation ------------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-000000000102');
select pg_temp.expect((select count(*) from public.clients)=1 and (select name from public.clients)='Client A','administrator A sees only Client A');
select pg_temp.expect_fail('insert into public.clients(tenant_id,name) values(''bbbbbbbb-0000-4000-8000-000000000002'',''leak'')','cannot write into another tenant');
select pg_temp.expect((select count(*) from public.sites)=1,'administrator A sees only Site A');
select pg_temp.back();
select pg_temp.act_as('00000000-0000-4000-8000-000000000106');
select pg_temp.expect((select count(*) from public.clients)=1 and (select name from public.clients)='Client B','administrator B sees only Client B');
select pg_temp.back();

-- 3 privilege escalation --------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-000000000103');  -- hr
select pg_temp.expect_fail('update public.profiles set role=''platform_owner'' where user_id=''00000000-0000-4000-8000-000000000103''','hr cannot self-promote');
select pg_temp.expect_fail('update public.profiles set role=''super_administrator'' where user_id=''00000000-0000-4000-8000-000000000105''','hr cannot grant super_administrator');
select pg_temp.expect_fail('update public.profiles set status=''suspended'' where user_id=''00000000-0000-4000-8000-000000000103''','hr cannot change own status');
update public.profiles set role='site_supervisor' where user_id='00000000-0000-4000-8000-000000000105';   -- allowed: managing others
select pg_temp.back();
update public.profiles set role='guard' where user_id='00000000-0000-4000-8000-000000000105';
select pg_temp.act_as('00000000-0000-4000-8000-000000000105');  -- guard
select pg_temp.expect_fail('update public.profiles set role=''administrator'' where user_id=''00000000-0000-4000-8000-000000000105''','guard cannot self-promote');
select pg_temp.expect_fail('update public.profiles set tenant_id=''bbbbbbbb-0000-4000-8000-000000000002'' where user_id=''00000000-0000-4000-8000-000000000105''','guard cannot change tenant');
select pg_temp.back();
select pg_temp.act_as('00000000-0000-4000-8000-000000000102');  -- administrator
select pg_temp.expect_fail('update public.profiles set role=''platform_owner'' where user_id=''00000000-0000-4000-8000-000000000105''','administrator cannot create a platform_owner');
select pg_temp.back();
select pg_temp.act_as('00000000-0000-4000-8000-000000000101');  -- platform owner may
update public.profiles set role='site_supervisor' where user_id='00000000-0000-4000-8000-000000000105';
select pg_temp.back();
update public.profiles set role='guard' where user_id='00000000-0000-4000-8000-000000000105';

-- 4 role-scoped writes ----------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-000000000105');  -- guard
select pg_temp.expect_fail('insert into public.clients(tenant_id,name) values(''aaaaaaaa-0000-4000-8000-000000000001'',''g'')','guard cannot create clients');
select pg_temp.expect((select count(*) from public.clients)=0,'guard cannot read clients');
select pg_temp.back();

-- 5 notifications via triggers -------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-000000000105');
insert into public.incidents(tenant_id,reported_by,title,description,severity) values('aaaaaaaa-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000105','Gate forced','desc','critical');
select pg_temp.back();
select pg_temp.expect((select count(*) from public.notifications where title like 'New critical incident' and recipient_user_id='00000000-0000-4000-8000-000000000102')=1,'managers notified of critical incident');
select pg_temp.expect((select count(*) from public.notifications where recipient_user_id='00000000-0000-4000-8000-000000000105')=0,'guard not notified of own report');
select pg_temp.act_as('00000000-0000-4000-8000-000000000105');
select pg_temp.expect((select count(*) from public.notifications)=0,'guard sees only own notifications');
select pg_temp.back();

-- 6 briefing approval controls -------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-000000000104');  -- supervisor can draft
insert into public.ai_briefings(id,tenant_id,headline,body,generated_by) values('b0000000-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000001','H','B','00000000-0000-4000-8000-000000000104');
select pg_temp.expect_fail('insert into public.ai_briefings(tenant_id,headline,body,generated_by,status) values(''aaaaaaaa-0000-4000-8000-000000000001'',''H'',''B'',''00000000-0000-4000-8000-000000000104'',''approved'')','cannot insert pre-approved');
update public.ai_briefings set status='approved';   -- RLS hides the row from update => 0 rows
select pg_temp.expect((select status from public.ai_briefings)='draft','supervisor cannot approve');
select pg_temp.back();
select pg_temp.act_as('00000000-0000-4000-8000-000000000108');  -- operations manager
update public.ai_briefings set status='approved', body='tampered', approved_by='00000000-0000-4000-8000-000000000101';
select pg_temp.expect((select status from public.ai_briefings)='approved' and (select body from public.ai_briefings)='B','manager approves; body immutable');
select pg_temp.expect((select approved_by from public.ai_briefings)='00000000-0000-4000-8000-000000000108','approver forced to caller');
select pg_temp.back();
select pg_temp.act_as('00000000-0000-4000-8000-000000000106');  -- other tenant
select pg_temp.expect((select count(*) from public.ai_briefings)=0,'briefings are tenant isolated');
select pg_temp.back();

-- 7 documents & storage ---------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-000000000109');  -- compliance
insert into public.documents(tenant_id,title,category,storage_path,mime_type,size_bytes) values('aaaaaaaa-0000-4000-8000-000000000001','Licence','compliance','aaaaaaaa-0000-4000-8000-000000000001/x.pdf','application/pdf',1000);
select pg_temp.expect_fail('insert into public.documents(tenant_id,title,storage_path,mime_type,size_bytes) values(''aaaaaaaa-0000-4000-8000-000000000001'',''t'',''bbbbbbbb-0000-4000-8000-000000000002/x.pdf'',''application/pdf'',10)','path must start with own tenant id');
select pg_temp.expect_fail('insert into public.documents(tenant_id,title,storage_path,mime_type,size_bytes) values(''aaaaaaaa-0000-4000-8000-000000000001'',''t'',''aaaaaaaa-0000-4000-8000-000000000001/y.exe'',''application/x-msdownload'',10)','mime allow-list');
select pg_temp.back();
select pg_temp.act_as('00000000-0000-4000-8000-000000000105');
select pg_temp.expect((select count(*) from public.documents)=0,'guards cannot read documents');
select pg_temp.back();
select pg_temp.act_as('00000000-0000-4000-8000-000000000106');
select pg_temp.expect((select count(*) from public.documents)=0,'documents are tenant isolated');
select pg_temp.back();

-- 8 patrol scans ----------------------------------------------------------
insert into public.patrol_routes(id,tenant_id,site_id,name) values('a0000000-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000001','50000000-0000-4000-8000-00000000000a','R1');
insert into public.patrol_checkpoints(id,tenant_id,route_id,name,code) values('ac000000-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','CP1','GATE-01');
insert into public.patrol_runs(id,tenant_id,route_id,employee_id,status) values('a1000000-0000-4000-8000-000000000001','aaaaaaaa-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-00000000000a','in_progress');
select pg_temp.act_as('00000000-0000-4000-8000-000000000105');
insert into public.patrol_checkpoint_events(tenant_id,run_id,checkpoint_id,method) values('aaaaaaaa-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','ac000000-0000-4000-8000-000000000001','code');
select pg_temp.expect_fail('insert into public.patrol_checkpoint_events(tenant_id,run_id,checkpoint_id,method) values(''aaaaaaaa-0000-4000-8000-000000000001'',''a1000000-0000-4000-8000-000000000001'',''ac000000-0000-4000-8000-000000000001'',''code'')','duplicate scan rejected');
select pg_temp.expect_fail('insert into public.patrol_checkpoints(tenant_id,route_id,name,code) values(''aaaaaaaa-0000-4000-8000-000000000001'',''a0000000-0000-4000-8000-000000000001'',''X'',''XXX-1'')','guards cannot define checkpoints');
select pg_temp.back();

-- 9 client error monitoring ----------------------------------------------
select pg_temp.act_as('00000000-0000-4000-8000-000000000105');
insert into public.client_errors(message,url) values('boom','/roster');
select pg_temp.expect_fail('insert into public.client_errors(user_id,message) values(''00000000-0000-4000-8000-000000000102'',''spoof'')','cannot spoof another user');
select pg_temp.expect((select count(*) from public.client_errors)=0,'guards cannot read error log');
select pg_temp.back();
select pg_temp.act_as('00000000-0000-4000-8000-000000000102');
select pg_temp.expect((select count(*) from public.client_errors)=1,'administrator reads tenant errors');
select pg_temp.back();

-- 10 audit coverage -------------------------------------------------------
select pg_temp.expect((select count(*) from public.audit_log where entity_type='ai_briefings')>=2,'briefing changes are audited');
select pg_temp.expect((select count(*) from public.audit_log where entity_type='profiles')>=1,'profile changes are audited');

select 'ALL SECURITY TESTS PASSED' as result;
rollback;
