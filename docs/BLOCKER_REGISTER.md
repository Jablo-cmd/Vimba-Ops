# Outstanding blocker register

Severity: Critical (must close before any customer data), High (before paying customer), Medium (before/at pilot with mitigation), Low. Status values: PASS = a test actually ran; FAIL/OPEN = defect or gap; NOT RUN = verification not yet possible. Security findings S-01…S-14 are in `SECURITY_VERIFICATION.md` and count toward the gates.

| ID | Sev | Finding | Evidence | Component | Required correction | Verification | Status |
|---|---|---|---|---|---|---|---|
| B-01 | Critical | Repo was not the source of truth for live (missing migration, 6 untracked tables, 7 functions, 5 triggers, different guard) | live catalog diff | migrations | adopted in files 6–7 | catalog diff on staging | **Repo fixed (PASS on PG16 A+B)**; staging diff NOT RUN |
| B-02 | Critical | Previous chain half-applies on live state (rpcs failed after foundation committed) | local replica experiment | foundation/rpcs | in-place evolution + guards | scenario B 276 assertions | **PASS (PG16)**; real Supabase NOT RUN |
| B-03 | Critical | No staging Supabase project exists; no real-Supabase test has run | — | all | create staging (owner approval), run `SUPABASE_INTEGRATION_TESTS.md` | spec §1–13 | NOT RUN |
| B-04 | Critical | S-01 HR→administrator escalation exists on live until security_core applied | live catalog (static) | profiles | apply via B-03 path | test on staging | OPEN |
| B-05 | High | No signed-in E2E suite; 15 workflows never exercised through UI+Supabase | only 8-check smoke | frontend | implement `E2E_TEST_MATRIX.md` | matrix | NOT RUN |
| B-06 | High | Offline queue in localStorage, no SW, rejected scans dropped from view | `PatrolPage.tsx` | field | IndexedDB + PWA + queue UI | `FIELD_TESTING.md` | OPEN |
| B-07 | High | No device testing (GPS, camera, iOS) | — | field | run checklist | checklist | NOT RUN |
| B-08 | High | Audit/OB tamper-evidence limited to application roles; no external anchor/pgaudit | S-03/S-04 | audit | mitigations in Security §1 | drill | OPEN |
| B-09 | High | `ai-copilot` unknown provenance, not in repo; `ai-orchestrator` stale | S-05/S-06 | edge fns | import, review, redeploy or delete | integration #7 | OPEN |
| B-10 | High | MFA, SMTP, redirect allow-list, signup policy, rate limits, leaked-password protection not configured/verified; app has no MFA flow | no MFA code in `src`; advisor | Auth | runbook §C | staging checks | OPEN |
| B-11 | High | No monitoring/error tracking wired (`client_errors` table not used by the frontend) | grep | ops | wire Sentry or client_errors; alerts | induced error shows up | OPEN |
| B-12 | High | No backup restore rehearsal | — | ops | runbook §F | measured RTO/RPO | NOT RUN |
| B-13 | Medium | Reports fetch client-side, error above 50,000 rows | `fetchAll` | reporting | server-side aggregation/pagination | load test | OPEN |
| B-14 | Medium | No load test | — | perf | plan in `PERFORMANCE.md` | k6 on staging | NOT RUN |
| B-15 | Medium | GPS attendance trust: device-reported coordinates are spoofable | design | attendance | document; supervisor review; optional QR at post | field test | OPEN (accepted risk to document) |
| B-16 | Medium | pg_cron not installed on live; scheduled expiry notifications inactive | `list_extensions` | scheduling | enable extension | cron run | OPEN |
| B-17 | Medium | Live `compliance_status` trigger conflicts with configurable windows (S-07) | live function | compliance | align/drop | test | OPEN |
| B-18 | Low | Local tests run PG16; live is PG17 | versions | tests | run on staging | — | OPEN |
| B-19 | Low | Accessibility beyond markup not audited | — | UI | axe + manual | — | NOT RUN |

## Gates
G1 B-01..B-04 closed on staging · G2 B-05 matrix green on staging · G3 B-06/B-07 pass on real devices · G4 B-08..B-10, S-09..S-12 closed · G5 B-11/B-12 closed · G6 B-13/B-14 acceptable for pilot size.
