# Vimba Ops production deployment

## Required
- Supabase project with every migration in `supabase/migrations/` applied (see "Database" below).
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` configured as GitHub Actions secrets/variables used by `.github/workflows/pages.yml`.
- A trusted platform-owner profile (see "Activating the first administrator").
- Auth email settings, redirect URLs, SMTP and MFA policy configured for the production domain.

## Security model
The browser only ever holds the Supabase publishable key. Service-role keys are never needed by the frontend. RLS is the final authorization boundary; route guards are UX only.

New sign-ups are created as `pending` guards with no tenant and no access. An administrator activates them in **Users & Access**. Only a platform owner / super administrator can grant platform-level roles or move users between tenants, and nobody can change their own role, status or tenant (enforced by the `profiles_privilege_guard` trigger and covered by `supabase/tests/rls_regression.sql`).

## Database
Migrations are idempotent and ordered. Apply with the CLI:

```bash
supabase link --project-ref <project-ref>
supabase db push
```

Migrations added after the original hardening set:

| File | Purpose |
| --- | --- |
| `20261209104403_vimba_ops_audit_tenant_default_storage.sql` | Audit triggers, tenant defaults, storage policies (already on production) |
| `20261210000100_notification_workflows.sql` | Notification triggers for incidents, leave and assignments |
| `20261210000200_ai_copilot_briefings.sql` | AI copilot conversations, briefings, quota |
| `20261210000300_completion_pack.sql` | Closes the HR/administrator self-promotion hole, revokes all `anon` grants, patrol checkpoints + scans, documents register, client error log, AI report columns |

The first two were applied to production earlier by SQL and are not recorded in `supabase_migrations.schema_migrations`; re-running them through `db push` is harmless because they are idempotent.

## Activating the first administrator
Run once in the Supabase SQL editor (runs as `postgres`, which the privilege guard allows). Replace the placeholders:

```sql
update public.profiles
   set role = 'platform_owner', status = 'active', tenant_id = '<tenant-uuid>'
 where user_id = (select id from auth.users where email = '<your-admin-email>');
```

Find the tenant id with `select id, name from public.tenants;`. After that, manage everyone else from **Users & Access**.

## AI copilot, briefings, reports and anomaly detection
```bash
supabase functions deploy ai-copilot
supabase secrets set ANTHROPIC_API_KEY=<key>      # optional: AI_MODEL (default claude-opus-5-5)
```
Redeploy after every change to `supabase/functions/ai-copilot` or `_shared`. Actions: `chat`, `briefing`, `report`, `anomalies`.

- Without the key: briefings and reports use a deterministic rules-based writer, anomaly detection (statistical z-score) still works, and chat answers that the provider is not configured.
- Data sent to the provider: aggregate counts, incident titles/severity/site names, compliance subject names and document types, shift/site names, employee numbers (no staff names). Review this against your privacy policy before enabling.
- Copilot tools are read-only and run with the signed-in user's JWT, so RLS limits what any user can retrieve. Briefings/reports are saved as drafts; only managers approve or reject. Rate limit: 60 messages per user per hour.

## Auth settings to enable in the dashboard
- Leaked-password protection (Auth → Providers → Email → Password security). Currently reported as disabled by the Supabase security advisor; it is a dashboard setting, not a migration.
- MFA for administrators, SMTP provider, Site URL and redirect URLs for the production domain.

## CI and monitoring
- `ci.yml`: typecheck, lint, security invariants, unit tests, build, Playwright e2e (mocked backend), `npm audit` (high), Deno type-check of both edge functions, and a Postgres 17 job that applies all migrations to an empty database and runs the RLS/security regression suite.
- `uptime.yml`: every two hours requests the production site and fails (GitHub notifies the repository watchers) if it is down.
- In-app: **System Health** (admin) shows database latency, client errors in the last 24 h, failed AI runs, pending users, expired compliance and the latest audit events. Browser errors are reported to `client_errors` (rate limited, PII-free). Purge old rows with `select private.purge_old_client_errors(30);`.

## End-to-end tests
`npm run e2e` starts Vite against a mocked Supabase backend. First run: `npx playwright install chromium`.

## Demo data
`supabase/demo-seed.sql` is for presentations on a non-production project only. Never load it into production.

## Backups and recovery
See `docs/RECOVERY.md`.
