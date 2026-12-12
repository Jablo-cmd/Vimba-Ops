# Backup and recovery

## State verified on 2026-12-12 (Supabase Management API, read-only)
- Project `Vimba-Ops`, region eu-west-2, status ACTIVE_HEALTHY.
- Physical backups (WAL-G) enabled; **point-in-time recovery is off**; **no scheduled backups were listed** for the project at the time of the check. This normally means the plan does not include daily backups.

**Action required (owner decision, billing):** upgrade to a plan that includes daily backups and enable PITR before storing real client data. Until then use the logical export below.

## Logical export (works on any plan)
Requires the database connection string (Dashboard → Connect) and PostgreSQL client tools. Store the output encrypted and off-platform.

```bash
pg_dump "$DATABASE_URL" --schema=public --no-owner --format=custom -f vimba-public-$(date +%F).dump
pg_dump "$DATABASE_URL" --schema=auth --data-only --format=custom -f vimba-auth-$(date +%F).dump   # users, if you need to restore logins
```
Storage objects (bucket `vimba-private-documents`) are not in the dump; copy them with the Storage API or `supabase storage cp`.

## Restore drill
1. Create an empty Supabase project (or local Postgres).
2. `supabase db push` to rebuild the schema from migrations, then `pg_restore --data-only --disable-triggers -d "$TARGET_URL" vimba-public-*.dump`.
3. Run `supabase/tests/rls_regression.sql` against it (see `scripts/db-test.sh`) to confirm policies survived.
4. Redeploy the `ai-copilot` function and re-set its secrets.

The schema itself is always reproducible from `supabase/migrations/`; CI proves that on every push by applying them to an empty Postgres.
