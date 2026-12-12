do $$ declare r text; begin foreach r in array array['anon','authenticated','supabase_auth_admin'] loop
  begin execute format('create role %I nologin', r); exception when duplicate_object then null; end; end loop;
  begin create role service_role nologin bypassrls; exception when duplicate_object then null; end; end $$;
create schema auth; create schema storage; create schema extensions; create extension if not exists pgcrypto;
create table auth.users(id uuid primary key default gen_random_uuid(), email text, created_at timestamptz default now(), raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'anon') $$;
create table storage.buckets(id text primary key,name text,public boolean default false,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name,'/') $$;
grant usage on schema auth,storage to anon,authenticated,supabase_auth_admin;
grant select on auth.users to authenticated;
grant all on all tables in schema storage to authenticated;
create schema supabase_migrations; 
