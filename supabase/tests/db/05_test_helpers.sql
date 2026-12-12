-- Test helpers (test database only). Impersonate a user the way PostgREST does: SET ROLE + JWT claim GUCs.
create schema if not exists t;
create or replace function t.uid(n text) returns uuid language sql immutable as $$ select md5('vimba-test:'||n)::uuid $$;
create table if not exists t.results(label text, ok boolean, detail text);
create or replace function t.try(who text, q text) returns text language plpgsql as $$
declare n bigint; role_name text := 'authenticated';
begin
  if who = 'anon' then role_name := 'anon'; end if;
  perform set_config('request.jwt.claim.sub', case when who in ('anon','service') then '' else t.uid(who)::text end, true);
  perform set_config('request.jwt.claim.role', case when who='service' then 'service_role' else role_name end, true);
  execute 'set local role ' || case when who='service' then 'service_role' else role_name end;
  begin
    execute q; get diagnostics n = row_count; reset role; return 'rows=' || n;
  exception when others then reset role; return 'err:' || sqlstate;
  end;
end $$;
-- want: 'err' (any error) | 'rows=N' | 'rows>0'
create or replace function t.expect(label text, who text, q text, want text) returns void language plpgsql as $$
declare got text := t.try(who, q); good boolean;
begin
  good := case when want='err' then got like 'err:%' when want='rows>0' then got ~ '^rows=[1-9]' else got = want end;
  insert into t.results values (label, good, got);
  if good then raise notice 'PASS %', label; else raise exception 'FAIL % (want %, got %)', label, want, got; end if;
end $$;
-- scalar query as a user, returns text
create or replace function t.scalar(who text, q text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', t.uid(who)::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  execute 'set local role authenticated';
  begin execute q into r; exception when others then reset role; return 'err:'||sqlstate; end;
  reset role; return r;
end $$;
create or replace function t.assert(label text, cond boolean) returns void language plpgsql as $$
begin insert into t.results values (label, cond, null); if cond then raise notice 'PASS %', label; else raise exception 'FAIL %', label; end if; end $$;
