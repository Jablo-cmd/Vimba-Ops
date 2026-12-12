# Production readiness assessment

**Classification: TECHNICALLY READY FOR INTERNAL TESTING (database/security layer verified; UI implemented but not exercised end-to-end against a live Supabase). NOT yet ready for a controlled pilot.**

## Evidence
| Check | Result |
|---|---|
| `scripts/db-test.sh` (real PostgreSQL 16, role impersonation, 12 roles' RLS, tenants A/B, client isolation) | 269 assertions passed |
| `scripts/db-race-test.sh` (two concurrent sessions) | 1 assignment committed; fails (2) if the lock is removed |
| `npm run typecheck`, `lint`, `security:check`, `test` (44), `build` | pass |
| `npm run e2e:smoke` (Chromium, built app, no backend) | 8 checks pass |
| `npm audit` | 0 vulnerabilities (was 17 incl. 3 critical) |

## Not verified (needs a live Supabase and owner action)
- Migrations against the real project (history unknown, see MIGRATION_HISTORY.md).
- Browser E2E of the 15 workflows; Supabase Auth, Storage upload via the real service, edge function behaviour.
- MFA/SMTP/redirects, monitoring, backup restore, load/performance.
- Device behaviour: GPS accuracy, camera/photo capture, offline queue on real phones.
- Accessibility audit beyond semantic markup/labels.

## Remaining engineering work
Server-side PDF; map provider; component tests and an authenticated Playwright E2E suite (only `npm run e2e:smoke` exists: unauthenticated boot/redirect checks); platform modules marked "Not yet built" in the app (digital twin, intelligent rostering, benchmarking, SOP, financial, integrations, API, marketplace, automated reporting).
