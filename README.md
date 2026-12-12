# Vimba Ops

Enterprise security operations platform for professional security and facilities companies.

Implemented: Supabase Auth, tenant-aware PostgreSQL/RLS with role-aware policies, clients/sites/posts/contracts, workforce, rostering (DB-enforced rules), server-recorded attendance, patrols with QR/GPS verification and an offline scan queue, incidents with an append-only history, a hash-chained Occurrence Book, compliance tracking, notifications, CSV reporting and an append-only audit log.

Not built (shown as such in the app): digital twin, automatic roster optimisation, SOP engine, financial intelligence, integrations/API/marketplace, scheduled reports, map rendering. See docs/PRODUCTION_READINESS.md for the honest status and docs/MIGRATION_HISTORY.md before applying any migration.

Tests: `npm test` (unit), `scripts/db-test.sh` and `scripts/db-race-test.sh` (PostgreSQL; need a superuser connection via PGHOST/PGPORT/PGUSER).

The browser uses only the Supabase publishable key. Never put a service-role or secret key in the Vite client.

See docs/DEPLOYMENT.md for production configuration.