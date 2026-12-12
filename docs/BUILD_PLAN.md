# Vimba Ops — Build Plan

## Phase 1 — Foundation
- [x] Repository
- [x] Architecture
- [x] Security boundaries
- [x] App shell
- [x] Authentication integration
- [x] Tenant model
- [x] RBAC model
- [x] Database migrations
- [x] RLS
- [x] Audit framework
- [x] CI

## Phase 2 — Workforce & operations
- [x] Companies / tenants
- [x] Workforce profiles
- [x] Sites / contracts / posts
- [x] Rostering with database conflict protection
- [x] Attendance
- [x] Incidents / occurrence book
- [x] Patrol routes / checkpoints / runs
- [x] Leave requests and balances schema
- [x] Client portal authorization architecture

## Phase 3 — Inventory & compliance
- [x] Configurable asset categories
- [x] Asset register and custody history
- [x] Compliance documents and expiry state
- [x] Controlled document path fields
- [x] Maintenance/status fields

## Phase 4 — Intelligence
- [x] AI operations copilot (read-only tool use under the caller's RLS; needs ANTHROPIC_API_KEY)
- [x] AI daily command-centre briefing (rules fallback without a key)
- [x] AI trend/anomaly detection (statistical z-score, works without an API key)
- [x] AI-assisted reports (weekly incident review, compliance, workforce; draft + approval)
- [x] AI output audit trail and human approval controls (briefing draft/approve, copilot message log)

## Phase 5 — Control & reporting
- [x] Operations dashboards
- [x] Compliance exceptions
- [x] Reporting workspace foundation
- [x] Audit explorer data model
- [x] In-app notifications (DB triggers + bell/inbox); external email/SMS/push providers need credentials
- [x] CSV export on every list (formula-injection safe)

## Phase 6 — Production hardening
- [x] Unit tests
- [x] RLS regression plan
- [x] E2E test suite and browser harness (Playwright, mocked Supabase)
- [x] CI gates
- [x] Remote database verification (read-only audit of production: RLS on every table, no permissive policies, invoker views, private bucket; findings in docs/RECOVERY.md and the completion-pack migration)
- [x] Storage policy verification (private bucket, 4 tenant-scoped policies; documents register tested in rls_regression.sql)
- [x] Monitoring (System Health page, client error log, uptime workflow)
- [x] Backup/recovery verification (status checked; PITR/daily backups need a plan upgrade, see docs/RECOVERY.md)
- [x] Deployment runbook
- [x] Final security review (privilege-escalation fix, anon revoke, DB behavioural tests, audit: 0 production vulnerabilities, secrets scan clean)

Production certification requires successful CI plus verification against a real Supabase project and production authentication/storage configuration.
## Phase 7 — Operational UI (added)
- [x] Create / edit / delete for clients, sites, posts, workforce, inventory, compliance, reports, patrol routes, shifts, leave types
- [x] Roster guard assignment with database overlap protection
- [x] Leave approval workflow and leave-type selector
- [x] Patrol run start / complete
- [x] Incident status workflow, attendance clock-out
- [x] Notification inbox with unread badge
- [x] Demo seed data (`supabase/demo-seed.sql`)

## Phase 8 — Completion pack
- [x] Users & Access administration page with safe role granting
- [x] Documents register with private storage upload/download
- [x] Patrol checkpoints and guard scan flow
- [x] System Health page, client error reporter, uptime workflow
- [x] AI reports and anomaly detection actions
- [x] Database security regression suite in CI; Deno type-check of edge functions in CI
- [x] Mobile layout pass (no horizontal overflow on any module)
