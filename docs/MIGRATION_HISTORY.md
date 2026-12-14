# Migration reconciliation specification

Status: **repo reconciled to the inspected live state; NOT applied to any Supabase project.** No live write was made while producing this.

## 1. Canonical history (evidence)
Read-only inspection of the live project `Vimba-Ops` (PG 17.12) on 2026-12-14:

| Source | Finding |
|---|---|
| `supabase_migrations.schema_migrations` | `20260929*` (5 files) + `20261209104403 vimba_ops_audit_tenant_default_storage`. **No `20260925*` version is recorded.** |
| PR #6 text | states the repo was reconciled to the connected project with the 0929 migrations |
| Repo before this change | `20260925*` (5 files) and `20260929*` (5 files) both under `supabase/migrations/` and mutually conflicting; `20261209104403` was **missing** from the repo |
| Live catalog vs repo | 21 of 27 public tables match the 0929 chain + `20261209104403` column-for-column. **6 tables, 7 functions and 5 triggers exist live with no migration** (below) |

**Conclusion:** `20260929*` is canonical. `20260925*` was never applied anywhere and cannot apply on an empty project. It now lives in `supabase/legacy_unapplied_migrations/` (kept for history, never run).

## 2. Live objects that had no migration (now adopted)
Tables: `ai_briefings`, `ai_copilot_messages`, `client_errors`, `documents`, `patrol_checkpoints`, `patrol_checkpoint_events`. Functions: `private.notify_user`, `notify_managers`, `purge_old_client_errors`, `public.trg_incident_notify`, `trg_assignment_notify`, `trg_leave_notify`, `trg_briefing_approval`. Triggers: `incident_notify`, `assignment_notify`, `leave_notify`, `briefing_approval`, `patrol_checkpoints_touch`. Also a stronger `prevent_profile_privilege_escalation` than the repo's (superseded by `20261212100000`).
All live tables hold **0 rows** (1 tenant, 1 profile, 1 audit row only) so in-place evolution is safe today. It will not be safe once pilot data exists: apply before onboarding.

## 3. Canonical chain after this change
| # | File | Purpose | On live |
|---|---|---|---|
| 1-5 | `20260929*` | original platform | already applied (skip) |
| 6 | `20261209104403_…audit_tenant_default_storage` | copy of the SQL recorded live | already applied (skip) |
| 7 | `20261210000000_adopt_untracked_live_objects` | every statement guarded (`to_regclass/to_regproc/pg_policies/pg_trigger`) | strict no-op; creates the objects on an empty project |
| 8 | `20261212100000_security_core` | trust helpers, profile lockdown, RLS rebuild, audit, private bucket, privilege sweep | applies |
| 9 | `20261212110000_operations_foundation` | pilot schema; **evolves** legacy patrol tables in place (refuses if they hold rows) | applies |
| 10 | `20261212120000_operations_rpcs` | RPCs, views, drops the three legacy notify triggers, final privilege sweep | applies |
| 11 | `20261213100000_scheduled_jobs` | pg_cron job only if the extension is installed | no-op until pg_cron enabled |

### Defects found by experiment (and fixed)
Applying the previous chain to a replica of live state (local PG16, **not** Supabase) produced a **half-applied database**: `security_core` and `foundation` committed, `rpcs` failed (`column x.received_at does not exist`) because `create table if not exists` silently skipped the legacy patrol tables. Also: every row change audited twice (legacy `<t>_audit` + `vimba_audit`), every incident/leave/assignment notified twice, API roles kept TRUNCATE/TRIGGER/REFERENCES. All fixed in files 7–10.

## 4. Verified vs not verified
| Claim | Evidence | Status |
|---|---|---|
| Chain applies to an empty PG16 DB (scenario A) | `scripts/db-test.sh` | **PASS** (276 assertions) |
| Chain applies on a reconstruction of live state (scenario B) and all assertions hold | same script, `supabase/tests/db/fixtures/live_state_reconstruction.sql` | **PASS** (276 assertions) |
| Identical on the real live project / on Supabase PG17 | not run | **NOT VERIFIED** |
| The fixture equals live exactly | reconstructed from catalog queries; omissions are possible | **NOT VERIFIED** — re-diff on staging (§5) |

## 5. Safe apply procedure (staging first, never blind `db push`)
1. Create a **staging** Supabase project by restoring/cloning live schema (`pg_dump --schema-only` of live, or a Supabase branch). Do not run anything against production yet.
2. `supabase migration list --db-url <staging>`; expect 0929 ×5 + 20261209104403 applied, nothing newer.
3. Dry run: `supabase db push --dry-run --db-url <staging>`; it must list exactly files 7–11 (the 0925 files must not appear).
4. Take a backup / note the PITR timestamp. `supabase db push --db-url <staging>`; each file is transactional per psql statement batch; if one fails the earlier ones remain: **stop, do not retry blindly**, read the error and restore from the backup.
5. Diff catalogs: `pg_dump --schema-only` staging vs a fresh project built from the repo only; the diff must be empty except Supabase-managed objects. Any difference means the fixture or baseline is wrong.
6. Run the staging suite (`docs/SUPABASE_INTEGRATION_TESTS.md`).
7. Only then repeat on production with an explicit owner go-ahead, after confirming the live row counts of the six legacy tables are still 0 (otherwise migration 9 deliberately aborts).
8. If the live `schema_migrations` ever disagrees with the repo, use `supabase migration repair` only to record versions already physically applied, after verifying the catalog.

## 6. Destructive / non-idempotent operations in the chain
`drop trigger if exists` (audit/notify duplicates), `drop constraint if exists` (patrol constraints), RLS rebuild drops and recreates every public policy in one transaction-less batch (a failure mid-way leaves partial policies → apply in staging, in a maintenance window), column rename `sequence → sequence_no` (guarded; aborts if data exists), `revoke` sweeps. No `DROP TABLE`, `TRUNCATE` or data deletion.
