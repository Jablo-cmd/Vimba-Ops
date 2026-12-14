# Supabase integration test specification (staging project)

**None of these has been run.** Plain-PostgreSQL tests do not substitute for them. Preconditions: a staging Supabase project cloned from live schema (never production), reconciliation applied per `MIGRATION_HISTORY.md §5`, test users created through Auth admin API (not SQL) for each role in two tenants, publishable + service keys held in the test runner's secrets only.

| # | Area | Test | Expected | Pass/Fail |
|---|---|---|---|---|
| 1 | Migrations | `supabase migration list` and `db push --dry-run` on staging | exactly files 7–11 pending, no 0925 | not run |
| 1b | Migrations | catalog diff staging vs repo-only fresh project | empty diff (ignoring Supabase-managed) | not run |
| 1c | Migrations | re-apply chain on an already-migrated copy | no errors, no duplicate triggers/policies | not run |
| 2 | Auth | sign in as each role through GoTrue; decode JWT | `sub`, `role=authenticated`; no custom claims trusted | not run |
| 2b | Auth | expired JWT, tampered JWT, anon key only | 401/empty on every table & RPC | not run |
| 2c | Auth | public signup disabled; user without profile | signup refused; profile-less user sees 0 rows | not run |
| 2d | Auth | disabled/offboarded user's refresh token | access removed within JWT TTL; profile `status` check blocks immediately | not run |
| 3 | PG roles | as `authenticator`→`authenticated`/`anon`/`service_role`: `select current_user, session_user` inside RPC | trusted-caller logic behaves as designed (S-11) | not run |
| 3b | PG roles | TRUNCATE/DDL attempts through PostgREST/RPC | denied | not run |
| 4 | RLS | PostgREST matrix: for each of the 27+ tables × 12 roles × (select/insert/update/delete) own tenant vs other tenant | equals `docs/AUTHORIZATION_MATRIX.md` | not run |
| 4b | RLS | client_user sees only own client's sites/incidents/reports | pass | not run |
| 4c | RLS | platform_owner cannot read operational tenant data unless policy says so | per matrix | not run |
| 5 | Storage | upload/read/delete `vimba-private-documents/<tenant>/…` per role; other tenant path; path traversal; wrong MIME; >10 MB; guard to `incidents/`+`patrols/` only; signed URL expiry | per policy | not run |
| 6 | RPC authz | call every public RPC as every role + anon + foreign tenant ids; invalid args | denies per matrix; clean errors | not run |
| 6b | RPC | idempotent replay of `client_event_id`; concurrent roster assign (2 sessions) | single row; single winner | not run |
| 7 | Edge functions | `ai-orchestrator` & `ai-copilot`: no JWT, expired JWT, guard JWT, other-tenant JWT, oversized body, rate limit burst | 401/403/429; no cross-tenant data | not run |
| 8 | pg_cron | `create extension pg_cron` on staging; run daily job manually and by schedule; `cron.job_run_details` | job runs; notifications generated once per day | not run |
| 9 | Provisioning | `platform_create_tenant` + `platform_provision_profile` via service key; then tenant admin logs in and creates site/employee | works; second tenant isolated | not run |
| 10 | Audit | change rows via API; read `audit_log` as admin/compliance/guard; attempt update/delete/truncate; `ob_verify_chain` after normal use | one audit row per change; writes denied; chain valid | not run |
| 11 | Audit (owner) | as `postgres`, disable trigger and edit row (drill) | succeeds ⇒ documents S-03; pgaudit shows it | not run |
| 12 | Backup | PITR/daily backup restore into a scratch project; run test 1b and 4 | identical behaviour | not run |
| 13 | Rate limits/SMTP | password reset email delivery; auth rate limits as configured | arrives from custom SMTP | not run |
