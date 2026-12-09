-- Restore audit logging, tenant defaulting and private document storage.

-- 1. Audit trail: write every row change on tenant tables to public.audit_log.
create or replace function private.audit_row_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tid uuid; eid uuid;
begin
  tid := coalesce((to_jsonb(new)->>'tenant_id')::uuid, (to_jsonb(old)->>'tenant_id')::uuid);
  eid := coalesce((to_jsonb(new)->>'id')::uuid, (to_jsonb(old)->>'id')::uuid);
  insert into public.audit_log(tenant_id, actor_user_id, action, entity_type, entity_id, old_data, new_data)
  values (tid, (select auth.uid()), tg_op, tg_table_name, eid,
          case when tg_op = 'INSERT' then null else to_jsonb(old) end,
          case when tg_op = 'DELETE' then null else to_jsonb(new) end);
  return coalesce(new, old);
end $$;
revoke all on function private.audit_row_change() from public, anon, authenticated;

do $$ declare t text; begin
  for t in select c.table_name from information_schema.columns c
           join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
           where c.table_schema = 'public' and c.column_name = 'tenant_id' and c.table_name <> 'audit_log' loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function private.audit_row_change()', t, t);
  end loop;
end $$;

-- 2. Default tenant_id from the caller's profile when an insert omits it.
create or replace function public.set_current_tenant() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.tenant_id is null then new.tenant_id = (select private.current_tenant_id()); end if;
  return new;
end $$;
revoke execute on function public.set_current_tenant() from public, anon;
grant execute on function public.set_current_tenant() to authenticated;

do $$ declare t text; begin
  for t in select c.table_name from information_schema.columns c
           join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
           where c.table_schema = 'public' and c.column_name = 'tenant_id' and c.table_name not in ('tenants', 'profiles', 'audit_log') loop
    execute format('drop trigger if exists %I_set_tenant on public.%I', t, t);
    execute format('create trigger %I_set_tenant before insert on public.%I for each row execute function public.set_current_tenant()', t, t);
  end loop;
end $$;

-- 3. Private document storage bucket, tenant-scoped by first path segment.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('vimba-private-documents', 'vimba-private-documents', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists vimba_documents_select on storage.objects;
drop policy if exists vimba_documents_insert on storage.objects;
drop policy if exists vimba_documents_update on storage.objects;
drop policy if exists vimba_documents_delete on storage.objects;
create policy vimba_documents_select on storage.objects for select to authenticated
  using (bucket_id = 'vimba-private-documents' and (select private.is_internal()) and (select private.can_access_tenant(((storage.foldername(name))[1])::uuid)));
create policy vimba_documents_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'vimba-private-documents' and (select private.is_internal()) and (select private.can_access_tenant(((storage.foldername(name))[1])::uuid)));
create policy vimba_documents_update on storage.objects for update to authenticated
  using (bucket_id = 'vimba-private-documents' and (select private.is_internal()) and (select private.can_access_tenant(((storage.foldername(name))[1])::uuid)))
  with check (bucket_id = 'vimba-private-documents' and (select private.is_internal()) and (select private.can_access_tenant(((storage.foldername(name))[1])::uuid)));
create policy vimba_documents_delete on storage.objects for delete to authenticated
  using (bucket_id = 'vimba-private-documents' and (select private.has_role(array['platform_owner','super_administrator','administrator','hr','compliance']::public.app_role[])) and (select private.can_access_tenant(((storage.foldername(name))[1])::uuid)));
