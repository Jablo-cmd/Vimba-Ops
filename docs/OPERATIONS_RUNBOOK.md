# Operations runbook (controlled pilot)

## Before first deploy (owner actions — none done by this change)
1. Resolve migration history: `docs/MIGRATION_HISTORY.md`.
2. Take a verified backup / enable point-in-time recovery. Rehearse a restore into a scratch project.
3. Apply the migrations to a **staging** Supabase project first; run `scripts/db-test.sh` equivalents manually (the harness needs a plain Postgres, not Supabase).
4. Redeploy the `ai-orchestrator` edge function (code changed: no fabricated confidence, refuses truncated data). Not deployed by this change.
5. Configure in the Supabase dashboard: SMTP, auth redirect URLs for the production domain, MFA policy for admin roles, password policy, disable public sign-up if users are provisioned centrally, rate limits.
6. Create the first tenant and platform owner with the service role through a trusted process (`platform_create_tenant`, `platform_provision_profile`). Never put the service-role key in Vite env.
7. Set monitoring/alerting (Supabase logs, uptime check on the site), and an error-tracking provider if wanted — none is wired in.

## Daily/regular
- Compliance expiry alerts are generated on demand (button) or by a scheduled call to `compliance_generate_expiry_notifications()` with service role — **no scheduler is configured** (use pg_cron or an external cron).
- Verify Occurrence Book integrity per site after any incident of concern (`ob_verify_chain`).

## Backup & restore
Supabase PITR (paid) or nightly `pg_dump`; storage objects are backed up separately (bucket `vimba-private-documents`). Test restores quarterly.

## Rollback
Frontend: redeploy previous build. Database: no down-migrations — restore from backup. Edge function: redeploy the previous version.

## Known operational limits
- Guard QR scanning is by typed/pasted code; there is no in-app camera scanner.
- Offline queue is per-device localStorage; clearing browser data loses unsent scans.
- PDF output is browser Print → Save as PDF; no server-side PDF or scheduled delivery.
- No user-administration UI for role changes (RPC exists).
