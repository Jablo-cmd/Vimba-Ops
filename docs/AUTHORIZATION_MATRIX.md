# Authorization matrix

Enforced in PostgreSQL (RLS, column grants, SECURITY DEFINER RPCs). The React `can()` map in `src/lib/roles.ts` only hides controls; it is never the boundary. Every cell below is exercised by `supabase/tests/db/20_security_core.sql` and `30_operations.sql` using real role impersonation (`SET ROLE authenticated` + JWT claims).

Legend: **W** = create/update, **D** = delete, **R** = read, **own** = own record only, **site** = own site only, **client** = own client only, — = no access.
Groups: MGMT = platform_owner, super_administrator, administrator, operations_manager, area_manager. SUP = MGMT + site_supervisor. ADM = platform_owner, super_administrator, administrator.

| Data / action | MGMT | site_supervisor | hr | finance | compliance | guard | client_admin / client_user |
|---|---|---|---|---|---|---|---|
| Clients, sites, posts, contracts | R W (D: ADM) | R | R | R | R | R site | R client |
| Employees | R; W MGMT+hr (D: ADM) | R | R W | R | R | R own | — |
| Shifts / assignments (rules enforced by DB trigger) | R W (D: ADM) | R W | R | R | R | R own | — |
| Attendance clock in/out | R; reconcile, correct, mark missed | R; verify, correct, mark missed | R | R | R | own, via RPC only | — |
| Leave | R; decide | R | R; decide | R | R | own request | — |
| Patrols: routes/checkpoints/assign/review | R W | R W | R | R | R | R own; start/scan/complete own | R client sites |
| Incidents | R; transition, assign, close/reopen (MGMT only) | R; transition (not close), assign | R | R | R | report; read own | R client sites |
| Occurrence Book | R; add | R; add | R | R | R | add (own site) | — |
| Compliance requirements | R W | R | R | R | R W (ADM+compliance) | — | — |
| Compliance items | R W | R | R W | R | R W; verify (ADM+compliance) | — | — |
| Analytics views | R | R | R | R | R | — | — (denied by view) |
| Notifications | own only; may set `read_at` only | same | same | same | same | same | same |
| Audit log (append-only; no role can write directly) | R: administrator only (platform roles across tenants) | — | — | — | R | — | — |
| Storage `vimba-private-documents` (private bucket, tenant-prefixed paths) | R/W own tenant; update/delete: ADM, hr, compliance | R/W own tenant | same | same | same | insert only under `<tenant>/incidents/` and `<tenant>/patrols/`; cannot read | — |

## Profile and role changes
- No role can insert profiles or update `role`, `tenant_id`, `client_id`, `employee_id`, `status` directly (column grants: authenticated may update `full_name` only; a trigger also rejects it).
- `admin_update_profile()` (administrator/hr only, never on self, same tenant, row-locked): administrator may assign any non-platform role; HR only guard, site_supervisor, compliance, finance, client_user; nobody may assign platform_owner or super_administrator.
- Tenant creation, tenant reassignment and platform roles: `platform_create_tenant()` / `platform_provision_profile()` — service_role only (JWT claim checked inside the definer function).

## Known gaps
- Users & roles page (`/users`, administrator/HR and above) calls `admin_update_profile`. New sign-ups have no tenant, so they are invisible to tenant admins until a platform operator attaches them with `platform_provision_profile` (service role).
- Client-portal analytics beyond the listed tables are intentionally not exposed.
