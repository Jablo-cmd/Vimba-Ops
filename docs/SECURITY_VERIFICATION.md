# Security verification report

Method: static review of every migration + read-only inspection of the live catalog + the PostgreSQL 16 test suite (276 assertions × 2 scenarios, plain PG with a Supabase shim: **not** Supabase Auth/PostgREST/Storage). Nothing here was exercised through real Supabase Auth, PostgREST or Storage.

## 1. Corrected claims
| Earlier claim | Correct statement |
|---|---|
| "Audit log is append-only, even for superusers" | **False as stated.** Triggers/grants stop `authenticated`, `anon` and `service_role` through the API. The table owner (`postgres`) and any superuser can `ALTER TABLE … DISABLE TRIGGER`, `DROP TRIGGER`, `SET session_replication_role=replica`, `TRUNCATE`, or rewrite rows. Supabase gives project admins the `postgres` login. Protection against privileged infrastructure access is **not provided**. |
| "Hash chain proves OB integrity" | It detects edits/deletions **that leave the chain inconsistent**. Anyone able to write the table (owner/superuser) can recompute the whole chain. Integrity is only provable if the latest head hash per site is anchored outside the database (see mitigations). |
| "Security verified" | Verified on plain PG16 with a shim. PG role grants, JWT claim plumbing (`request.jwt.claims`), PostgREST, Storage and Auth hooks are unverified. |

Application-role protection (tested): API roles cannot INSERT/UPDATE/DELETE/TRUNCATE `audit_log`, `incident_events`, `occurrence_book_entries`; append-only triggers fire for them.
Privileged-infrastructure protection (**absent**): owner/superuser bypass. Mitigations required for a paying customer: (a) `pgaudit` (available, not installed on live) with logs shipped off-project; (b) restrict who holds the `postgres` credential, rotate it, enable MFA on the Supabase org; (c) PITR/backups; (d) nightly export of per-site OB head hashes + audit row counts to an external append-only store (e.g. object-lock bucket) and compare; (e) optional event trigger blocking DDL against `audit_log` (still bypassable by a superuser, but alerts).

## 2. Findings
Status key: PASS = verified by a test that ran; OPEN = defect/gap; UNVERIFIED = needs real Supabase.

| ID | Sev | Finding | Evidence | Component | Required correction | Verification | Status |
|---|---|---|---|---|---|---|---|
| S-01 | **Critical** | Live HR/admin (non-platform) can set another user's role incl. `administrator` via `profiles_update` policy + live guard | Live policy/function text read from catalog (static); repo `20261212100000` replaces it; tests "hr cannot promote another user directly" pass on scenario B | profiles RLS, `prevent_profile_privilege_escalation` | Apply security_core to live (after staging) | Re-run test on staging with real JWTs; live exploit NOT attempted | OPEN on live / PASS in repo tests |
| S-02 | High | API roles hold TRUNCATE/TRIGGER/REFERENCES on all live tables, TRUNCATE on `audit_log` | live `role_table_grants` | grants | `revoke … ` sweeps in files 8 and 10 + default privileges | tests "authenticated cannot TRUNCATE audit_log/incidents" pass (A and B) | OPEN on live / PASS in repo |
| S-03 | High | Audit bypassable by owner/superuser | trigger/DDL semantics | audit_log | §1 mitigations | pgaudit log shows DISABLE TRIGGER in a drill | OPEN |
| S-04 | Medium | Hash chain not externally anchored | design | `ob_verify_chain` | external head-hash anchoring job | compare anchored vs DB in drill | OPEN |
| S-05 | High | Edge function `ai-copilot` v2 is live but **not in the repo**; author/review unknown | live `get_edge_function`; `verify_jwt:true`; uses caller JWT (RLS applies); read-only tools; CORS `*`; rate limit via DB count (race-able); stores fabricated `confidence=min(.99,|z|/6)`; unverified model id and beta header | edge function | import source into repo, code review, remove invented confidence, pin CORS origin, decide keep/remove | review sign-off + integration test with expired/foreign JWT | OPEN |
| S-06 | Medium | `ai-orchestrator` live v3 differs from repo; repo version not deployed | `list_edge_functions` | edge function | redeploy from repo to staging first | invoke with each role | OPEN |
| S-07 | Medium | Live compliance trigger hard-codes a 30-day window; app uses configurable warning days | live function vs `compliance_*` RPCs | compliance | align or drop trigger; `status` column read by `ai-copilot` | test with 45-day warning setting | OPEN |
| S-08 | Low | `private.is_guard()` executable by anon on live | live ACL | function ACL | revoked in file 8 | structural test "anon cannot execute any function" passes | OPEN on live / PASS in repo |
| S-09 | Medium | Leaked-password protection disabled | live advisor (only advisory) | Auth settings | enable in dashboard (Pro plan feature) | advisor re-run | OPEN |
| S-10 | High | No self-signup/onboarding path decision: a new `auth.users` row has no profile ⇒ no access (safe), but nothing prevents public signup creating orphan users | design | Auth config | disable public signup; invite-only via service role | attempt signup on staging | UNVERIFIED |
| S-11 | Medium | Trusted-caller design: `private.is_trusted_caller()` trusts JWT role claim `service_role` or (no claim and session_user in postgres/supabase_admin) | code | helpers | confirm on real Supabase that PostgREST always sets `request.jwt.claims` for service key and that `session_user` is `authenticator` for API calls | staging RPC test w/ service key, anon key, user JWT | UNVERIFIED |
| S-12 | Medium | Storage policies tested only against shim `storage.objects` | shim | storage | real upload/download tests per role and cross-tenant | see integration spec §5 | UNVERIFIED |
| S-13 | Medium | Tenant isolation, RLS on all 27+ tables, 12 roles | `20_security_core.sql` + `30_operations.sql` (tenants A/B, client isolation, platform separation) | RLS | — | passes on PG16 | PASS (PG16) / UNVERIFIED (Supabase) |
| S-14 | Low | `anon` has no table or function privileges | structural tests | grants | — | passes | PASS (PG16) |

## 3. Service-role boundaries
`platform_create_tenant`, `platform_provision_profile` granted to `service_role` only; `service_role` must exist only in server-side scripts / edge functions, never in `VITE_*` variables (checked by `npm run security:check`). Nothing in the frontend bundle references it. Not verified: that the production hosting environment does not expose it.

## 4. Not reviewed
Third-party dependencies beyond `npm audit` (0 vulnerabilities), penetration testing, Supabase platform configuration (JWT expiry, CAPTCHA, MFA enforcement), Realtime channels (RLS on Realtime not assessed).
