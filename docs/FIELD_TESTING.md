# Mobile / field testing checklist and offline architecture

**Nothing below has been executed on a device.** Test on at least one low-end Android (Chrome), one recent Android, one iPhone (Safari + installed PWA), on 4G, weak 3G and airplane mode, outdoors for GPS.

## Checklist (record device, OS, browser, result, evidence)
| Area | Case | Expected |
|---|---|---|
| GPS attendance | permission granted / denied / "ask every time" / revoked mid-session | clear message; denied ⇒ recorded as unverified, never blocked silently |
| | accuracy >100 m, indoors, mock-location app | server flags verification level; device GPS is advisory only (known limit) |
| | clock in outside geofence | recorded with exception, supervisor visible |
| QR scanning | camera permission denied/granted; low light; damaged/foreign-tenant/expired QR | rejected with reason, nothing stored as verified |
| | browsers without `BarcodeDetector` (iOS Safari, Firefox) | typed-code fallback exists in the patrol page; verify it works end-to-end on-device |
| Camera/photo | evidence upload on slow link; app backgrounded | resumes or queues |
| Offline | scan 20 checkpoints offline, reopen app, then reconnect | all replayed once, in order |
| | kill browser/OS reclaims tab while queued | queue survives |
| | clear site data / "clear browsing data" / private mode / storage eviction | **data loss today** (see below) — must be warned/prevented |
| Sync | replay same event twice; partial failure; 401 during sync; server rejects (outside radius) | duplicates impossible (`client_event_id`); rejected items visible to user, not dropped silently |
| Network | flap during request; request succeeded but response lost | idempotent retry |
| Time | device clock wrong by ±1 day | server time authoritative; device time advisory |
| Battery/background | screen lock during patrol | state recovered |

## Current implementation and gaps
Offline queue (`ScanQueue`) stores in **localStorage** (~5 MB, synchronous, evictable, wiped by "clear site data"), no service worker, no background sync, rejected scans are not retained for review. Server idempotency (`client_event_id` unique per tenant) is sound in the DB tests.

## Recommended durable architecture (for pilot-grade field use)
1. Move the queue to **IndexedDB** (e.g. `idb`), request `navigator.storage.persist()` and surface the result.
2. Installable PWA + service worker (Workbox) for app-shell caching so the app opens offline; Background Sync where supported, foreground retry elsewhere (iOS).
3. Visible queue screen: pending / synced / rejected (with server reason); rejected items kept until acknowledged; warn before logout or clear.
4. Photo evidence stored as blobs in IndexedDB, uploaded after the event row.
5. Retry with exponential backoff; stop on 401 and re-auth without discarding the queue.
6. Supervisors get a "last sync" and "unsynced events" indicator per guard.
Until 1–3 exist, the pilot must treat offline patrol recording as **best effort** and require a paper/OB fallback.
