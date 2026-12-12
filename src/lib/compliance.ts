/** Compliance expiry logic mirroring the database view v_compliance_status. Warning window is configuration, not a legal assumption. */
export type ComplianceStatus="superseded"|"rejected"|"no_expiry"|"expired"|"expiring"|"valid";
export function daysUntil(expiry:string,today:string):number{
  const d=(s:string)=>Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10));
  return Math.round((d(expiry)-d(today))/86_400_000);
}
export function complianceStatus(i:{expiry:string|null;today:string;warningDays:number;superseded?:boolean;rejected?:boolean}):ComplianceStatus{
  if(i.superseded)return "superseded";
  if(i.rejected)return "rejected";
  if(!i.expiry)return "no_expiry";
  const days=daysUntil(i.expiry,i.today);
  if(days<0)return "expired";
  return days<=i.warningDays?"expiring":"valid";
}
export type Gap="missing"|"expired"|"unverified"|null;
export function complianceGap(items:{status:ComplianceStatus;verified:boolean}[]):Gap{
  const current=items.filter(i=>i.status!=="superseded"&&i.status!=="rejected");
  if(!current.length)return "missing";
  if(current.some(i=>i.verified&&i.status!=="expired"))return null;
  if(current.every(i=>i.status==="expired"))return "expired";
  return "unverified";
}
