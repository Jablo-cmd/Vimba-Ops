# Production readiness assessment (pre-pilot verification)

**Classification: TECHNICALLY READY FOR INTERNAL TESTING. NOT READY for a controlled pilot. No numeric readiness score is assigned** — a score would require evidence from a real Supabase environment, signed-in E2E runs, device tests and a restore rehearsal, none of which exist. A number would be invented.

## Evidence that exists (all ran)
| Check | Result |
|---|---|
| `scripts/db-test.sh` scenario A (empty project) | 276 assertions pass |
| `scripts/db-test.sh` scenario B (replica of live state, reconstructed) | 276 assertions pass |
| `scripts/db-race-test.sh` | 1 of 2 concurrent assignments committed |
| typecheck, lint, `security:check`, unit tests, build, `npm audit` (0 vulns), `e2e:smoke` | passed at the previous commit; re-run `security:check` after this change passed; others unchanged (no frontend change in this step) |
Caveat: PostgreSQL 16 + a Supabase shim, not Supabase (PG17, GoTrue, PostgREST, Storage).

## What this verification found
See `BLOCKER_REGISTER.md` and `SECURITY_VERIFICATION.md`. Headlines: the repo did not match live (6 tables, 7 functions, 5 triggers and one migration missing; the earlier chain would have **half-applied** on live); live permits HR→administrator escalation and gives API roles TRUNCATE; two earlier security claims were overstated (audit immutability, hash chain) and are corrected; an unreviewed second edge function is live; offline field recording is not durable.

## Documents
`MIGRATION_HISTORY.md` (reconciliation spec) · `SECURITY_VERIFICATION.md` · `SUPABASE_INTEGRATION_TESTS.md` · `E2E_TEST_MATRIX.md` · `FIELD_TESTING.md` · `PILOT_RUNBOOK.md` · `PERFORMANCE.md` · `BLOCKER_REGISTER.md`.

## WHAT MUST HAPPEN BEFORE THE FIRST PAYING SECURITY COMPANY IS ONBOARDED
1. **Owner approval for a staging Supabase project** cloned from live schema; apply the reconciled chain there (never blind `db push` on production); catalog diff clean.
2. **Run the Supabase integration suite and the signed-in E2E matrix on staging** and fix what fails (RLS via PostgREST, storage, RPC authz, JWT trusted-caller behaviour, edge functions, pg_cron, provisioning).
3. **Close the live security defects** by applying security_core via that rehearsed path: HR→admin escalation, API-role TRUNCATE, duplicate audit/notifications.
4. **Field-test on real phones** and replace the localStorage queue with IndexedDB + PWA + a visible rejected/pending queue, or contractually limit the pilot to supervised use with paper/OB fallback.
5. **Edge functions:** import and review `ai-copilot` (or delete it), redeploy `ai-orchestrator` from the repo.
6. **Configure and prove** SMTP, MFA (app support needed), redirect URLs, signup off, rate limits, leaked-password protection, monitoring/error tracking, PITR, and a timed **restore rehearsal**.
7. **Tamper-evidence mitigations** (pgaudit, restricted `postgres` credential, external head-hash anchoring) or an explicit written disclosure to the customer that audit protection does not cover privileged database access.
8. **Reporting limits and a load test** sized to the pilot (≤300 guards): server-side aggregation or confirmed acceptable volumes.
9. **Explicit owner go-ahead** for each production change; then provision platform owner → tenant → tenant admin by the runbook.
Until gates G1–G6 in the register are closed, onboarding a paying customer would rest on unverified claims.
