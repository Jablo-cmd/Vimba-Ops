-- In-app notification workflows: incidents, leave decisions and shift assignments.
-- Delivery to email/SMS/push providers is out of scope here; those providers read from public.notifications.

create or replace function private.notify_user(p_tenant uuid, p_user uuid, p_title text, p_message text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_user is null or p_tenant is null then return; end if;
  insert into public.notifications(tenant_id,recipient_user_id,title,message) values(p_tenant,p_user,p_title,p_message);
end$$;

create or replace function private.notify_managers(p_tenant uuid, p_title text, p_message text, p_roles public.app_role[])
returns void language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(tenant_id,recipient_user_id,title,message)
  select p_tenant,p.user_id,p_title,p_message from public.profiles p
  where p.tenant_id=p_tenant and p.status='active' and p.role=any(p_roles);
end$$;

create or replace function public.trg_incident_notify() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' and new.severity in('high','critical') then
    perform private.notify_managers(new.tenant_id,'New '||new.severity||' incident',new.title,
      array['platform_owner','super_administrator','administrator','operations_manager','area_manager','site_supervisor']::public.app_role[]);
  elsif tg_op='UPDATE' and new.status is distinct from old.status then
    perform private.notify_user(new.tenant_id,new.reported_by,'Incident status updated','"'||new.title||'" is now '||replace(new.status,'_',' ')||'.');
    if new.status='escalated' then
      perform private.notify_managers(new.tenant_id,'Incident escalated',new.title,
        array['platform_owner','super_administrator','administrator','operations_manager']::public.app_role[]);
    end if;
  end if;
  return new;
end$$;

create or replace function public.trg_leave_notify() returns trigger language plpgsql security definer set search_path='' as $$
declare v_user uuid; v_name text;
begin
  if tg_op='INSERT' then
    select full_name into v_name from public.employees where id=new.employee_id;
    perform private.notify_managers(new.tenant_id,'Leave request pending',coalesce(v_name,'An employee')||' requested leave '||new.start_date||' to '||new.end_date||'.',
      array['platform_owner','super_administrator','administrator','operations_manager','area_manager','hr']::public.app_role[]);
  elsif new.status is distinct from old.status then
    select user_id into v_user from public.profiles where employee_id=new.employee_id limit 1;
    perform private.notify_user(new.tenant_id,v_user,'Leave '||new.status,'Your leave request for '||new.start_date||' to '||new.end_date||' was '||new.status||'.');
  end if;
  return new;
end$$;

create or replace function public.trg_assignment_notify() returns trigger language plpgsql security definer set search_path='' as $$
declare v_user uuid; v_start timestamptz;
begin
  select user_id into v_user from public.profiles where employee_id=new.employee_id limit 1;
  select starts_at into v_start from public.shifts where id=new.shift_id;
  perform private.notify_user(new.tenant_id,v_user,'New shift assigned','You have been assigned a shift starting '||to_char(v_start,'YYYY-MM-DD HH24:MI')||'.');
  return new;
end$$;

revoke all on function private.notify_user(uuid,uuid,text,text), private.notify_managers(uuid,text,text,public.app_role[]) from public,anon,authenticated;
revoke all on function public.trg_incident_notify(), public.trg_leave_notify(), public.trg_assignment_notify() from public,anon,authenticated;

drop trigger if exists incident_notify on public.incidents;
create trigger incident_notify after insert or update of status on public.incidents for each row execute function public.trg_incident_notify();
drop trigger if exists leave_notify on public.leave_requests;
create trigger leave_notify after insert or update of status on public.leave_requests for each row execute function public.trg_leave_notify();
drop trigger if exists assignment_notify on public.shift_assignments;
create trigger assignment_notify after insert on public.shift_assignments for each row execute function public.trg_assignment_notify();

-- Staff may mark their own notifications read (policy already exists); allow deleting own notifications too.
drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_delete_own on public.notifications for delete to authenticated using(recipient_user_id=(select auth.uid()));

-- Operational indexes for the new list/filter screens.
create index if not exists shift_assignments_employee_idx on public.shift_assignments(employee_id);
create index if not exists notifications_recipient_unread_idx on public.notifications(recipient_user_id) where read_at is null;
