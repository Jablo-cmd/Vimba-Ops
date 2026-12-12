import {getAnalytics,listGaps,listIncidents,listRoutes,listSites,listEmployees,incidentSla,type Analytics} from "./operations";
import {calculateSiteRisks,type SiteRisk} from "../lib/riskModel";

export const RISK_WINDOW_DAYS=30;
export type OperationalSnapshot={analytics:Analytics|null;risks:SiteRisk[];window:{start:string;end:string};routes:number;truncated:false};

/** Site risk uses explicit incident dates and complete (paginated) reads; nothing is silently truncated. */
export async function operationalSnapshot(now=new Date()):Promise<OperationalSnapshot>{
  const window={start:new Date(now.getTime()-RISK_WINDOW_DAYS*864e5).toISOString(),end:new Date(now.getTime()+1000).toISOString()};
  const [analytics,sites,employees,incidents,gaps,routes]=await Promise.all([getAnalytics(),listSites(),listEmployees(),listIncidents(window),listGaps(),listRoutes()]);
  const staff:Record<string,number>={};for(const e of employees){if(e.employment_status==="active"&&e.site_id)staff[String(e.site_id)]=(staff[String(e.site_id)]??0)+1}
  const gapBySite:Record<string,number>={};for(const g of gaps){if(g.subject_type==="site")gapBySite[g.subject_id]=(gapBySite[g.subject_id]??0)+1}
  const risks=calculateSiteRisks({sites:sites.filter(s=>s.status==="active").map(s=>({id:String(s.id),name:String(s.name)})),incidents:incidents.map(i=>({site_id:i.site_id,severity:i.severity as "low",status:i.status,occurred_at:i.occurred_at})),window,activeStaffBySite:staff,complianceGapsBySite:gapBySite});
  return{analytics,risks,window,routes:routes.length,truncated:false};
}
export interface SlaRow{incident_id:string;site_id:string|null;contract_id:string|null;sla_incident_response_minutes:number|null;sla_incident_resolution_hours:number|null;response_breached:boolean|null;resolution_breached:boolean|null}
export async function slaSummary(){
  const rows=(await incidentSla()) as SlaRow[];
  const tally=(f:"response_breached"|"resolution_breached")=>({breached:rows.filter(r=>r[f]===true).length,met:rows.filter(r=>r[f]===false).length,noTarget:rows.filter(r=>r[f]===null).length});
  return{total:rows.length,response:tally("response_breached"),resolution:tally("resolution_breached")};
}
