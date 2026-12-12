# Vimba Ops production deployment

## Required
- Supabase project with the migration in supabase/migrations/ applied.
- VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY configured in the deployment environment.
- At least one tenant and a trusted administrator/platform-owner profile provisioned through a controlled admin process.
- Authentication email settings, redirect URLs, SMTP and MFA policy configured for the production domain.
- Private Storage bucket and tenant-scoped object policies configured before enabling document uploads.

## Security
The browser uses only the Supabase publishable key. Service-role credentials are never required by the frontend. RLS is the final authorization boundary; route guards are only a UX layer.

New registrations are created as pending profiles. A trusted administrator must activate the account and assign its tenant and role. Public self-registration must never create privileged roles.

## CI
GitHub Actions runs install, typecheck, lint, tests and production build. The verification workflow is manually triggerable.

## External configuration
Supabase project provisioning, SMTP/email, MFA, production DNS, notification providers and initial administrator provisioning require credentials or business decisions outside the repository.
## Applying the latest migration and demo data
- Apply `supabase/migrations/20260930090000_notification_workflows.sql` (notification triggers) with `supabase db push` or the dashboard SQL editor. It has not yet been run against a live project.
- For presentations only, run `supabase/demo-seed.sql` against a non-production project, then link your admin profile to the demo tenant (instructions in the file header).
- Email/SMS/push delivery reads from `public.notifications`; connect a provider with its own credentials outside the browser.

## End-to-end tests
`npm run e2e` starts Vite with a mocked Supabase backend (no real credentials needed). First run: `npx playwright install chromium`.

## AI copilot and daily briefing
- Apply `supabase/migrations/20260930120000_ai_copilot_briefings.sql` and deploy the `ai-copilot` edge function (`supabase functions deploy ai-copilot`).
- Set the secret `ANTHROPIC_API_KEY` on the function (`supabase secrets set ANTHROPIC_API_KEY=...`). Optional: `AI_MODEL` (default `claude-opus-5-5`).
- Without the key, briefings fall back to a deterministic rules-based summary and the copilot reports that the provider is not configured.
- Data sent to the provider: aggregate counts, incident titles/severity/site names, compliance subject names and document types, shift/site names, employee numbers (no staff names). Review this against your privacy policy before enabling.
- Copilot tools are read-only and run with the signed-in user's JWT, so RLS limits what any user can retrieve. Briefings are saved as drafts; only managers can approve or reject.
