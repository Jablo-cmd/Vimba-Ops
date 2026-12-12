# Migration history — READ BEFORE APPLYING TO ANY DATABASE

## What the repository contains
| Series | Files | Status |
|---|---|---|
| `20260925*` | 5 | **Cannot be applied to an empty database.** `20260925123000_security_hardening.sql` runs `create policy … on public.v_site_performance`, which is a view (policies cannot be created on views). It also overlaps the 0929 series. |
| `20260929*` | 5 | Applies cleanly on an empty database and builds the schema the application uses. |
| `20261212100000_security_core.sql` | 1 | New. Fixes the profile privilege-escalation hole, rebuilds role-aware RLS, tenant integrity, append-only audit, private storage. |
| `20261212110000_operations_foundation.sql` | 1 | New. Schema for the seven modules. |
| `20261212120000_operations_rpcs.sql` | 1 | New. Server-side workflows, reporting views, function-privilege hygiene. |

No existing migration was edited or deleted. The automated database tests apply every file **except** the `20260925*` set, with that exclusion stated in `scripts/db-test.sh`.

## What is NOT known
The state of the live Supabase project (which of the two series, if either, was applied; whether `supabase_migrations.schema_migrations` matches these files) was **not inspected**. No live database was queried or changed.

## Owner decision required before the first deploy
1. Run `supabase migration list` against the target project and compare with the table above.
2. If the project was built from the **0929** series: apply the three `202612121*` migrations. They are written to be applied on top of 0929 and are transactional per file.
3. If the project was built from the **0925** series, or from a mix: stop. Take a full backup, then decide whether to repair history (`supabase migration repair`) or to rebuild. Do not run `supabase db push` blindly: with the 0925 files present it will fail on an empty database.
4. Once decided, the superseded series should be retired by a reviewed change (for example moved to `supabase/legacy/`). That is a history decision for the owner, so it has not been made here.

## Rollback
Each new migration is additive plus policy replacement. To roll back, restore the pre-migration backup (point-in-time recovery on Supabase paid plans, or `pg_dump`). There are no automatic down-migrations; do not apply to production without a verified backup.
