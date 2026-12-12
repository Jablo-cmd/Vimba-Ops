-- AI daily briefings (draft -> approved by a human) and copilot conversation log.

create table if not exists public.ai_briefings(
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  briefing_date date not null default current_date,
  status text not null default 'draft' check(status in('draft','approved','rejected')),
  headline text not null,
  body text not null,
  metrics jsonb not null default '{}'::jsonb,
  model_provider text,
  model_name text,
  generated_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists ai_briefings_tenant_date_idx on public.ai_briefings(tenant_id,briefing_date desc,created_at desc);
create index if not exists ai_briefings_generated_by_idx on public.ai_briefings(generated_by);
create index if not exists ai_briefings_approved_by_idx on public.ai_briefings(approved_by);

create table if not exists public.ai_copilot_messages(
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  role text not null check(role in('user','assistant')),
  content text not null check(char_length(content)<=20000),
  tool_calls jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ai_copilot_messages_conv_idx on public.ai_copilot_messages(conversation_id,created_at);
create index if not exists ai_copilot_messages_user_idx on public.ai_copilot_messages(user_id,created_at desc);
create index if not exists ai_copilot_messages_tenant_idx on public.ai_copilot_messages(tenant_id);

alter table public.ai_briefings enable row level security;
alter table public.ai_copilot_messages enable row level security;
revoke all on public.ai_briefings, public.ai_copilot_messages from anon;
grant select,insert,update on public.ai_briefings to authenticated;
grant select,insert on public.ai_copilot_messages to authenticated;

drop policy if exists ai_briefings_select on public.ai_briefings;
create policy ai_briefings_select on public.ai_briefings for select to authenticated
  using((select private.can_access_tenant(tenant_id)) and (select private.is_internal()));
drop policy if exists ai_briefings_insert on public.ai_briefings;
create policy ai_briefings_insert on public.ai_briefings for insert to authenticated
  with check((select private.can_access_tenant(tenant_id)) and (select private.is_internal()) and status='draft' and generated_by=(select auth.uid()));
-- Only managers may approve or reject; the approver is always the caller.
drop policy if exists ai_briefings_update on public.ai_briefings;
create policy ai_briefings_update on public.ai_briefings for update to authenticated
  using((select private.can_access_tenant(tenant_id)) and (select private.has_role(array['platform_owner','super_administrator','administrator','operations_manager','area_manager']::public.app_role[])))
  with check((select private.can_access_tenant(tenant_id)) and (select private.has_role(array['platform_owner','super_administrator','administrator','operations_manager','area_manager']::public.app_role[])) and (approved_by is null or approved_by=(select auth.uid())));

drop policy if exists ai_copilot_messages_select on public.ai_copilot_messages;
create policy ai_copilot_messages_select on public.ai_copilot_messages for select to authenticated
  using(user_id=(select auth.uid()) and (select private.can_access_tenant(tenant_id)));
drop policy if exists ai_copilot_messages_insert on public.ai_copilot_messages;
create policy ai_copilot_messages_insert on public.ai_copilot_messages for insert to authenticated
  with check(user_id=(select auth.uid()) and (select private.can_access_tenant(tenant_id)) and (select private.is_internal()));

-- Keep approval fields consistent regardless of what the client sends.
create or replace function public.trg_briefing_approval() returns trigger language plpgsql set search_path='' as $$
begin
  if new.status is distinct from old.status then
    if new.status in('approved','rejected') then new.approved_by=(select auth.uid()); new.approved_at=now();
    else new.approved_by=null; new.approved_at=null; end if;
  end if;
  new.headline=old.headline; new.body=old.body; new.metrics=old.metrics; new.tenant_id=old.tenant_id;
  return new;
end$$;
revoke all on function public.trg_briefing_approval() from public,anon,authenticated;
drop trigger if exists briefing_approval on public.ai_briefings;
create trigger briefing_approval before update on public.ai_briefings for each row execute function public.trg_briefing_approval();
