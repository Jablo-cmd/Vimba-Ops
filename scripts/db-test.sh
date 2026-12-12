#!/usr/bin/env bash
# Applies the Supabase shim + all reconciled migrations to an EMPTY Postgres database and runs the security regression tests.
# usage: DATABASE_URL=postgres://postgres@localhost:5432/vimba_test scripts/db-test.sh   (database must be empty and disposable)
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to a disposable, empty database}"
cd "$(dirname "$0")/.."
psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -f supabase/tests/shim.sql
for f in supabase/migrations/2026092908*.sql supabase/migrations/20260929083*.sql supabase/migrations/202612*.sql; do
  [ -e "$f" ] || continue
  echo "applying $f"; psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done
psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -f supabase/tests/rls_regression.sql | grep -E "PASSED" 
