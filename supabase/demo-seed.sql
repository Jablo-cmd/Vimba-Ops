-- OPTIONAL demo data for client presentations. NOT a migration: run manually against a non-production project.
-- Creates one demo tenant with clients, sites, posts, guards, assets, compliance items, routes, shifts and leave types.
-- After running, link your admin profile to the demo tenant:
--   update public.profiles set tenant_id='00000000-0000-4000-8000-000000000001', role='administrator', status='active' where user_id='<your auth user id>';
begin;
insert into public.tenants(id,name,status) values('00000000-0000-4000-8000-000000000001','Demo Security Services','active') on conflict do nothing;

insert into public.clients(id,tenant_id,name,account_number,status) values
('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000001','Northgate Retail Group','ACC-1001','active'),
('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000001','Harbourview Logistics','ACC-1002','active'),
('00000000-0000-4000-8000-000000000103','00000000-0000-4000-8000-000000000001','Summit Medical Estates','ACC-1003','active')
on conflict do nothing;

insert into public.sites(id,tenant_id,client_id,name,city,operating_hours,status) values
('00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','Northgate Mall','Johannesburg','24/7','active'),
('00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000102','Harbourview Depot','Durban','06:00-22:00','active'),
('00000000-0000-4000-8000-000000000203','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000103','Summit Hospital Campus','Pretoria','24/7','active')
on conflict do nothing;

insert into public.posts(id,tenant_id,site_id,name,status) values
('00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000201','Main Gate','active'),
('00000000-0000-4000-8000-000000000302','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000201','Control Room','active'),
('00000000-0000-4000-8000-000000000303','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000202','Truck Entrance','active'),
('00000000-0000-4000-8000-000000000304','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000203','Emergency Entrance','active')
on conflict do nothing;

insert into public.employees(id,tenant_id,employee_number,full_name,rank,employment_status,site_id) values
('00000000-0000-4000-8000-000000000401','00000000-0000-4000-8000-000000000001','E-0001','Thabo Mokoena','Guard','active','00000000-0000-4000-8000-000000000201'),
('00000000-0000-4000-8000-000000000402','00000000-0000-4000-8000-000000000001','E-0002','Naledi Dlamini','Guard','active','00000000-0000-4000-8000-000000000201'),
('00000000-0000-4000-8000-000000000403','00000000-0000-4000-8000-000000000001','E-0003','Sipho Nkosi','Supervisor','active','00000000-0000-4000-8000-000000000202'),
('00000000-0000-4000-8000-000000000404','00000000-0000-4000-8000-000000000001','E-0004','Ayesha Patel','Guard','active','00000000-0000-4000-8000-000000000203'),
('00000000-0000-4000-8000-000000000405','00000000-0000-4000-8000-000000000001','E-0005','Pieter van Wyk','Guard','active','00000000-0000-4000-8000-000000000203')
on conflict do nothing;

insert into public.leave_types(id,tenant_id,name,code,status) values
('00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000001','Annual leave','AL','active'),
('00000000-0000-4000-8000-000000000502','00000000-0000-4000-8000-000000000001','Sick leave','SL','active'),
('00000000-0000-4000-8000-000000000503','00000000-0000-4000-8000-000000000001','Family responsibility','FR','active')
on conflict do nothing;

insert into public.assets(id,tenant_id,asset_number,name,category,status) values
('00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000000001','RAD-001','Handheld radio','radio','active'),
('00000000-0000-4000-8000-000000000602','00000000-0000-4000-8000-000000000001','VEH-001','Patrol vehicle','vehicle','active'),
('00000000-0000-4000-8000-000000000603','00000000-0000-4000-8000-000000000001','BCM-001','Body camera','body_camera','in_maintenance')
on conflict do nothing;

insert into public.compliance_items(id,tenant_id,subject_name,document_type,expiry_date) values
('00000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000001','Thabo Mokoena','PSIRA registration',current_date+400),
('00000000-0000-4000-8000-000000000702','00000000-0000-4000-8000-000000000001','Naledi Dlamini','PSIRA registration',current_date+20),
('00000000-0000-4000-8000-000000000703','00000000-0000-4000-8000-000000000001','Patrol vehicle VEH-001','Roadworthy certificate',current_date-5)
on conflict do nothing;

insert into public.patrol_routes(id,tenant_id,site_id,name,status) values
('00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000201','Mall perimeter','active'),
('00000000-0000-4000-8000-000000000802','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000203','Hospital night round','active')
on conflict do nothing;

insert into public.shifts(id,tenant_id,site_id,post_id,starts_at,ends_at,status,required_staff) values
('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000301',date_trunc('day',now())+interval '1 day 06:00',date_trunc('day',now())+interval '1 day 18:00','planned',2),
('00000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000203','00000000-0000-4000-8000-000000000304',date_trunc('day',now())+interval '1 day 18:00',date_trunc('day',now())+interval '2 day 06:00','planned',2)
on conflict do nothing;
commit;
