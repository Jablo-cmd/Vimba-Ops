#!/usr/bin/env bash
# Real concurrency test: two simultaneous sessions try to roster the same guard onto two overlapping shifts.
# Without the per-employee advisory lock both commit; with it exactly one succeeds.
set -euo pipefail
cd "$(dirname "$0")/.."
DB="vimba_race_$$"
psql -qX -d postgres -c "create database $DB" >/dev/null
trap 'psql -qX -d postgres -c "drop database if exists $DB with (force)" >/dev/null' EXIT
export PGOPTIONS='--client-min-messages=warning'
psql -qX -v ON_ERROR_STOP=1 -d $DB -f supabase/tests/db/00_supabase_shim.sql >/dev/null
for f in $(ls supabase/migrations/*.sql | grep -v "/20260925" | sort); do psql -qX -v ON_ERROR_STOP=1 -d $DB -f $f >/dev/null; done
psql -qX -v ON_ERROR_STOP=1 -d $DB >/dev/null <<'SQL'
insert into public.tenants(id,name) values ('00000000-0000-0000-0000-0000000000a1','Race Co');
insert into public.sites(id,tenant_id,name) values ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1','S');
insert into public.employees(id,tenant_id,employee_number,full_name) values ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000a1','R1','Racer');
insert into public.shifts(id,tenant_id,site_id,starts_at,ends_at) values
 ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1',now()+interval '2 days',now()+interval '2 days 8 hours'),
 ('00000000-0000-0000-0000-0000000000d2','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1',now()+interval '2 days 2 hours',now()+interval '2 days 10 hours');
SQL
A="insert into public.shift_assignments(tenant_id,shift_id,employee_id) values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000c1')"
B="insert into public.shift_assignments(tenant_id,shift_id,employee_id) values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000d2','00000000-0000-0000-0000-0000000000c1')"
( psql -qX -d $DB -c "begin; $A; select pg_sleep(1.5); commit;" >/tmp/race1.out 2>&1 || true ) &
sleep 0.4
( psql -qX -d $DB -c "$B" >/tmp/race2.out 2>&1 || true ) &
wait
n=$(psql -qXAt -d $DB -c "select count(*) from public.shift_assignments")
echo "assignments committed: $n (expected exactly 1)"
[ "$n" = "1" ] && echo "RACE TEST PASSED" || { echo "RACE TEST FAILED"; exit 1; }
