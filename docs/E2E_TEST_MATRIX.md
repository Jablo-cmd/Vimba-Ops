# Signed-in E2E test matrix (Playwright against staging Supabase)

**Not implemented / not run.** Only `npm run e2e:smoke` exists (8 unauthenticated checks, no backend). Roles: PO platform operator, TA tenant admin, HR, SUP supervisor, G guard, CL client-portal user (plus a second tenant B and a second client for boundary tests). Cell codes: ✔ must succeed, ✖ must be denied (UI hidden AND API refuses), – not applicable.

| # | Workflow | PO | TA | HR | SUP | G | CL | Pass/Fail |
|---|---|---|---|---|---|---|---|---|
| 1 | Provision tenant + first admin (service path) | ✔ (script) | ✖ | ✖ | ✖ | ✖ | ✖ | not run |
| 2 | Manage users/roles (`admin_update_profile`) | ✖ | ✔ | ✔ limited | ✖ | ✖ | ✖ | not run |
| 3 | Clients / sites / posts CRUD | ✖ | ✔ | ✖ | read | read own | read own | not run |
| 4 | Employee lifecycle (hire, next-of-kin, offboard) | ✖ | ✔ | ✔ | read | own | ✖ | not run |
| 5 | Rostering (create, assign, double-booking, relief) | ✖ | ✔ | read | ✔ | own shifts | ✖ | not run |
| 6 | Attendance clock in/out (GPS, geofence, late/absent) | ✖ | ✔ view | view | view | ✔ | ✖ | not run |
| 7 | Patrol (assign, start, scan QR/GPS, complete, missed) | ✖ | ✔ | ✖ | ✔ | ✔ | summary | not run |
| 8 | Incident report + attachments + escalation | ✖ | ✔ | ✖ | ✔ | ✔ create | view own | not run |
| 9 | Occurrence Book entry + chain verify | ✖ | ✔ | ✖ | ✔ | ✔ create | ✖ | not run |
| 10 | Compliance documents (upload, verify, reject, renew, expiry) | ✖ | ✔ | upload | view | own upload | ✖ | not run |
| 11 | Leave request / decision | ✖ | ✔ | ✔ | ✔ | request | ✖ | not run |
| 12 | Notifications bell / mark read | – | ✔ | ✔ | ✔ | ✔ | ✔ | not run |
| 13 | Reports + CSV export (tenant scoped) | ✖ | ✔ | HR only | ✔ | ✖ | ✖ | not run |
| 14 | Client portal (own sites, incidents, SLA view) | ✖ | – | – | – | – | ✔ | not run |
| 15 | Audit log view | ✖ unless platform policy | ✔ | ✖ | ✖ | ✖ | ✖ | not run |

(Expected cells derive from `docs/AUTHORIZATION_MATRIX.md`; resolve any disagreement there first.)

## Mandatory cross-cutting cases for every workflow
- **Negative / authz:** each ✖ cell attempted by direct API call with that user's JWT.
- **Invalid input:** empty, over-length, wrong type, negative numbers, bad dates (end<start), bad timezone, HTML/SQL metacharacters, emoji, 10 MB+ file, disallowed MIME.
- **Session:** token expiry mid-form (refresh then retry; no silent data loss), sign-out in another tab, revoked/disabled user, clock skew.
- **Tenant boundary:** IDs of tenant B in URL/body/storage path from tenant A; client A user requesting client B records.
- **Concurrency:** two supervisors assigning the same guard; double-submit of clock-in; two devices replaying the same `client_event_id`; simultaneous OB entries on one site (chain stays valid).
- **UX states:** loading, empty, error, forbidden, offline banners.
- **Accessibility:** keyboard-only pass of workflows 6–9, axe scan.
