# Pilot deployment runbook (draft: every step needs owner approval and a staging rehearsal first)

Nothing here has been executed. Do not run any step against production until the Gate G1–G6 list in `BLOCKER_REGISTER.md` is closed.

## A. Environments
Staging project (clone of live schema) → rehearse everything → production. Separate keys per environment. Frontend env vars hold only the project URL and publishable key. The service-role key lives in a secret manager / CI secret and the operator's shell, never in the repo or `VITE_*`.

## B. Order of operations (production, after staging passes)
1. Freeze changes; record PITR timestamp; confirm backups enabled (plan must include PITR).
2. Confirm the six legacy tables are still empty; run `supabase migration list`.
3. `db push --dry-run`, then apply files 7–11 (see `MIGRATION_HISTORY.md §5`). Run the post-migration catalog diff and the staging test suite subset that is read-only.
4. Enable `pg_cron` (Dashboard → Database → Extensions) then re-run `20261213100000` (idempotent) or schedule the job manually; check `cron.job_run_details` next day.
5. Redeploy `ai-orchestrator` from the repo; import, review and redeploy (or delete) `ai-copilot`.
6. Deploy frontend build.

## C. Auth configuration checklist
Disable public signup (invite-only); custom SMTP (SPF/DKIM/DMARC on the sender domain) and a delivered-email test; Site URL + redirect allow-list = production origin only; JWT expiry and refresh-token reuse interval reviewed; enable leaked-password protection and minimum password policy; MFA (TOTP) required for platform owner and tenant administrators (enforced in UI/policy: **not yet implemented in the app**); CAPTCHA/rate limits on auth endpoints; separate platform-owner account with hardware-key-protected email.

## D. Provisioning
1. Platform owner: create via Auth admin, then `platform_provision_profile` with the service key from an operator shell (existing live profile 1 verified: role platform_owner).
2. Tenant: `platform_create_tenant(...)` via service key (timezone validated).
3. Tenant admin: invite by email; `platform_provision_profile`; admin logs in, changes password, enrols MFA.
4. Tenant admin creates users via the Users page (`admin_update_profile` matrix applies).
5. Smoke: run workflows 2–9 with a pilot account before handing over.

## E. Monitoring and incident response
Supabase logs + advisors weekly; uptime check on the frontend and a PostgREST health call; frontend error tracking (the `client_errors` table exists: wire it or use Sentry — **not yet done**); alerts on: failed auth spikes, 5xx rate, DB CPU/connection use, storage growth, `cron` failures, pgaudit hits for `DISABLE TRIGGER`/`session_replication_role`.

## F. Backup / restore
Enable PITR; weekly logical `pg_dump` to an external bucket; export OB head hashes nightly (see Security §1). **Restore rehearsal** into a scratch project before go-live: restore, run catalog diff, run RLS matrix, record time taken (RTO) and data loss window (RPO). Not performed.

## G. Edge function redeploy
`supabase functions deploy <name> --project-ref <staging>` first; confirm secrets (`ANTHROPIC_API_KEY` etc.) set in function secrets, JWT verification on, CORS pinned to the app origin; invoke with each role and a foreign-tenant JWT.

## H. Rollback
Migrations are forward-only. Rollback = restore PITR to the recorded timestamp (data after it is lost) or a prepared compensating migration reviewed in staging. Frontend rollback = redeploy previous build; DB policies are backward-compatible with the previous UI only if staging proved it — test that explicitly.
