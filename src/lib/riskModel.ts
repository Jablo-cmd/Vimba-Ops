/**
 * Deterministic, explainable site-risk rules. This is a transparent weighted score, NOT a statistical or machine-learned model:
 * the number is a prioritisation aid, not a probability, and carries no calibrated confidence.
 * Incidents are associated to sites by incidents.site_id and counted only inside the explicit date window.
 */
export type RiskLevel="low"|"medium"|"high"|"critical";
export type IncidentRow={site_id:string|null;severity:"low"|"medium"|"high"|"critical";status:string;occurred_at:string};
export type SiteRow={id:string;name:string};
export type RiskInput={sites:SiteRow[];incidents:IncidentRow[];window:{start:string;end:string};activeStaffBySite:Record<string,number>;complianceGapsBySite:Record<string,number>};
export type SiteRisk={siteId:string;siteName:string;score:number;level:RiskLevel;drivers:string[];basis:"deterministic_rules"};
export const RISK_WEIGHTS={severity:{low:2,medium:5,high:10,critical:18},openMultiplier:1.5,maxIncident:50,complianceGap:8,maxCompliance:24,noStaff:20,thresholds:{medium:25,high:50,critical:75}} as const;
export const OPEN_STATUSES=["open","under_review","escalated"];
export function riskLevel(score:number):RiskLevel{const t=RISK_WEIGHTS.thresholds;return score>=t.critical?"critical":score>=t.high?"high":score>=t.medium?"medium":"low"}
export function calculateSiteRisks(i:RiskInput):SiteRisk[]{
  const start=Date.parse(i.window.start),end=Date.parse(i.window.end);
  if(!(start<end))throw new RangeError("Risk window start must precede its end");
  return i.sites.map(s=>{
    const inWindow=i.incidents.filter(x=>x.site_id===s.id&&Date.parse(x.occurred_at)>=start&&Date.parse(x.occurred_at)<end);
    const raw=inWindow.reduce((sum,x)=>sum+RISK_WEIGHTS.severity[x.severity]*(OPEN_STATUSES.includes(x.status)?RISK_WEIGHTS.openMultiplier:1),0);
    const incidentPts=Math.min(RISK_WEIGHTS.maxIncident,raw);
    const gaps=i.complianceGapsBySite[s.id]??0;
    const compliancePts=Math.min(RISK_WEIGHTS.maxCompliance,gaps*RISK_WEIGHTS.complianceGap);
    const staffPts=(i.activeStaffBySite[s.id]??0)===0?RISK_WEIGHTS.noStaff:0;
    const score=Math.round(Math.min(100,incidentPts+compliancePts+staffPts));
    const drivers:string[]=[];
    if(inWindow.length)drivers.push(`${inWindow.length} incident(s) in window (${inWindow.filter(x=>OPEN_STATUSES.includes(x.status)).length} open)`);
    if(gaps)drivers.push(`${gaps} compliance gap(s)`);
    if(staffPts)drivers.push("No active employee assigned to site");
    return{siteId:s.id,siteName:s.name,score,level:riskLevel(score),drivers:drivers.length?drivers:["No rule triggered in the selected window"],basis:"deterministic_rules" as const};
  }).sort((a,b)=>b.score-a.score||a.siteName.localeCompare(b.siteName));
}
