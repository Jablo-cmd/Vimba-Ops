#!/usr/bin/env bash
# Builds a throwaway database, applies the Supabase shim + every migration in order,
# then runs each supabase/tests/db/[1-9]*.sql file. Requires a reachable PostgreSQL superuser.
# Usage: PGHOST=/tmp PGPORT=54329 PGUSER=postgres scripts/db-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."
SCENARIO="${SCENARIO:-both}"   # A = empty project, B = replica of the live project's state, both = A then B
if [ "$SCENARIO" = both ]; then
  SCENARIO=A "$0" && SCENARIO=B "$0"; exit $?
fi
DB="vimba_test_$(echo "$SCENARIO" | tr A-Z a-z)_$$"
export PGOPTIONS='--client-min-messages=warning'
psql -qX -v ON_ERROR_STOP=1 -d postgres -c "create database $DB" >/dev/null
trap 'psql -qX -d postgres -c "drop database if exists $DB with (force)" >/dev/null' EXIT
run(){ psql -qX -v ON_ERROR_STOP=1 -d "$DB" -f "$1" >/dev/null; }
echo "##### SCENARIO $SCENARIO"
run supabase/tests/db/00_supabase_shim.sql
for f in $(ls supabase/migrations/*.sql | sort); do
  # Scenario B: live already had the 0929 chain + 20261209104403 + untracked objects (reconstructed fixture) before anything newer.
  if [ "$SCENARIO" = B ] && [[ "$f" > supabase/migrations/20261209999999 ]] && [ -z "${FIXTURE_DONE:-}" ]; then
    echo "fixture: live_state_reconstruction"; run supabase/tests/db/fixtures/live_state_reconstruction.sql; FIXTURE_DONE=1
  fi
  echo "migrate: $f"; run "$f"
done
fail=0
TESTS=$(ls supabase/tests/db/[1-9]*.sql | sort)
for f in $TESTS; do
  echo "== $f"
  if ! PGOPTIONS="--client-min-messages=notice" psql -qX -v ON_ERROR_STOP=1 -d "$DB" -f "$f" 2>&1 | tee /tmp/vimba_dbtest.out | grep -E '^(NOTICE|ERROR|psql:)' ; then :; fi
  if grep -qE 'ERROR|FAIL' /tmp/vimba_dbtest.out; then fail=1; fi
done
[ $fail -eq 0 ] && echo "DB TESTS PASSED" || { echo "DB TESTS FAILED"; exit 1; }
