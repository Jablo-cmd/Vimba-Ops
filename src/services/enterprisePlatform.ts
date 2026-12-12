import {fetchAll,getAnalytics,type Analytics} from "./operations";

export type PlatformModule =
  | "digital-twin"|"workforce-intelligence"|"intelligent-rostering"|"case-management"
  | "sop-workflows"|"financial-intelligence"|"audit-security"|"automated-reporting"
  | "integrations"|"api-platform"|"marketplace"|"benchmarking";

export const PLATFORM_MODULES: Record<PlatformModule,{label:string;description:string}> = {
  "digital-twin": {label:"Operational Digital Twin",description:"A live operational model linking workforce, sites, incidents, compliance, patrols and service pressure."},
  "workforce-intelligence": {label:"Workforce Intelligence",description:"Workforce utilisation, attendance exceptions, deployment coverage and compliance signals."},
  "intelligent-rostering": {label:"Intelligent Rostering",description:"Constraint-aware roster analysis and staffing-gap detection before manager approval."},
  "case-management": {label:"Evidence & Case Management",description:"Structured incident-to-case lifecycle with evidence, actions, approvals and auditability."},
  "sop-workflows": {label:"Digital SOP Engine",description:"Executable operational procedures with controlled steps, approvals and escalation paths."},
  "financial-intelligence": {label:"Financial & Margin Intelligence",description:"Operational cost and contract-margin architecture linking labour, sites, service delivery and contracts."},
  "audit-security": {label:"Enterprise Security & Audit",description:"Security posture, privileged actions, access boundaries and immutable operational audit design."},
  "automated-reporting": {label:"Automated Reporting",description:"Scheduled operational, compliance, SLA and executive reporting with evidence-linked outputs."},
  "integrations": {label:"Integration Platform",description:"Provider-neutral connectors, inbound events and outbound webhooks around a stable domain contract."},
  "api-platform": {label:"Vimba API Platform",description:"Versioned API resources, scopes, idempotency and service-account architecture."},
  "marketplace": {label:"Vimba Marketplace",description:"A governed extension model for integrations, reports, workflows and domain add-ons."},
  "benchmarking": {label:"Benchmarking & Trends",description:"Historical baseline and tenant-scoped performance comparisons without exposing cross-tenant data."},
};

/**
 * Honest implementation status per module. "counts" = shows database-calculated counts only, no analysis.
 * "planned" = no working feature yet; the page says so. Nothing here is labelled "intelligent", "live" or "ready" unless it is.
 */
export type ImplementationStatus="counts"|"planned";
export const IMPLEMENTATION_STATUS:Record<PlatformModule,{status:ImplementationStatus;summary:string}>={
  "digital-twin":{status:"planned",summary:"No simulation or spatial model exists. Only the current counts below are real."},
  "workforce-intelligence":{status:"counts",summary:"Counts from live records. No forecasting, fatigue or utilisation modelling."},
  "intelligent-rostering":{status:"planned",summary:"Rostering rules (overlap, rest, leave, capacity) are enforced in the database on the Rostering page. There is no automatic roster generation or optimisation."},
  "case-management":{status:"planned",summary:"Incident history and the Occurrence Book exist on the Incidents page. A separate case workflow does not exist."},
  "sop-workflows":{status:"planned",summary:"Not implemented."},
  "financial-intelligence":{status:"planned",summary:"Not implemented. No cost, rate or margin data is stored."},
  "audit-security":{status:"counts",summary:"An append-only audit log is recorded in the database and can be read on the Audit log page. No anomaly detection or posture scoring exists."},
  "automated-reporting":{status:"planned",summary:"Reports are generated on demand from the Reports page. There is no scheduler or email delivery."},
  "integrations":{status:"planned",summary:"Not implemented."},
  "api-platform":{status:"planned",summary:"Not implemented."},
  "marketplace":{status:"planned",summary:"Not implemented."},
  "benchmarking":{status:"planned",summary:"Not implemented. No cross-period or cross-tenant comparison is performed."},
};

export type PlatformSnapshot={analytics:Analytics|null;understaffedShifts:number;sites:number};
export async function platformSnapshot(): Promise<PlatformSnapshot> {
  const [analytics,coverage,sites]=await Promise.all([
    getAnalytics(),
    fetchAll<{is_understaffed:boolean}>((a,b)=>import("../lib/supabase").then(m=>m.requireSupabase().from("v_shift_coverage").select("is_understaffed").eq("is_future",true).eq("is_understaffed",true).range(a,b))),
    fetchAll<{id:string}>((a,b)=>import("../lib/supabase").then(m=>m.requireSupabase().from("sites").select("id").eq("status","active").range(a,b))),
  ]);
  return {analytics,understaffedShifts:coverage.length,sites:sites.length};
}

/** Counts only. Every value is a database count or null when unavailable; there is no composite or invented score. */
export function derivePlatformSignals(snapshot: PlatformSnapshot) {
  const a=snapshot.analytics;
  return {
    activeSites:snapshot.sites,
    activeEmployees:a?.active_employees??null,
    onDuty:a?.on_duty_today??null,
    openIncidents:a?.open_incidents??null,
    complianceExceptions:a?.compliance_exceptions??null,
    attendanceExceptions:a?.attendance_exceptions??null,
    understaffedFutureShifts:snapshot.understaffedShifts,
  };
}

export function moduleReadiness(module: PlatformModule) {
  return IMPLEMENTATION_STATUS[module];
}
