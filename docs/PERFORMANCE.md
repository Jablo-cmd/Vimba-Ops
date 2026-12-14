# Performance investigation and load-test plan

**No measurements were taken; no figures are claimed.**

## The 50,000-row limit
`src/services/operations.ts` `fetchAll()` pages the API 1,000 rows at a time and **throws** ("Result exceeds 50000 rows; narrow the date range") past `maxRows` (default 50,000), so nothing is silently truncated but a large tenant gets an error instead of a report; report aggregation happens in the browser. The Dashboard KPIs already come from a database view (`v_operational_analytics`). Consequences: memory/time grows linearly, mobile devices struggle well before 50k, and results beyond the cap are wrong for totals.

## Decision
| Surface | Decision |
|---|---|
| Lists (employees, incidents, shifts, attendance) | keyset/offset **pagination** with server-side filters and sort; default 50 rows |
| Dashboards/KPIs/SLA/reports | **server-side aggregation** (SQL views/RPCs, `security_invoker`) returning summary rows; never ship raw rows to the browser |
| CSV export | server-side streaming/chunked export with a date range required; show "truncated" warning if capped |
| Indexes | confirm `(tenant_id, created_at/starts_at)` composite indexes on attendance, shift_assignments, incidents, patrol_checkpoint_events, audit_log with `EXPLAIN (ANALYZE, BUFFERS)` on seeded data |
| Until implemented | the cap + error stays; ReportsPage shows row counts |

## Load-test plan (run on staging only, with seeded synthetic data)
| Profile | Tenants / guards | Data volume | Traffic | Pass criteria (to be agreed, not yet measured) |
|---|---|---|---|---|
| Pilot | 1–3 companies, ≤300 guards, ≤40 sites | 12 months: ~2M attendance/scan events synthesised | 100 concurrent users; shift-change burst: all guards clock in within 10 min; 30 s patrol scan cadence | p95 API latency target set from baseline run; 0 data loss; 0 duplicate events |
| Commercial | 20+ tenants, ≤5,000 guards | 5× pilot per tenant | 1,000 concurrent; burst at shift change | as above + connection pool (Supavisor) headroom, replica lag |
Tooling: k6 against PostgREST/RPC with real JWTs per user; `pg_stat_statements` for top queries; compare RLS cost (`private.current_*` helpers are `STABLE` and wrapped in `select` for initplan caching — verify in plans). Measure: p50/p95/p99, error rate, DB CPU, connections, report generation time at 10k/100k/1M rows, browser memory on a low-end phone.
