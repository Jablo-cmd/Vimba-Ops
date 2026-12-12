/** Explicit date windows for reports and analytics. Ranges are inclusive local dates interpreted in the tenant timezone. */
export type DateRange={from:string;to:string};
const ISO=/^\d{4}-\d{2}-\d{2}$/;
export function isISODate(v:string):boolean{if(!ISO.test(v))return false;const d=new Date(v+"T00:00:00Z");return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v}
export function validateRange(r:DateRange,maxDays=366):string|null{
  if(!isISODate(r.from)||!isISODate(r.to))return "Enter valid dates.";
  if(r.from>r.to)return "The start date must not be after the end date.";
  const days=(Date.parse(r.to)-Date.parse(r.from))/86_400_000+1;
  return days>maxDays?`The range may not exceed ${maxDays} days.`:null;
}
/** UTC instant at which the given local calendar date starts in an IANA timezone. */
export function localDayStartUtc(date:string,timeZone:string):Date{
  const guess=new Date(date+"T00:00:00Z");
  const fmt=new Intl.DateTimeFormat("en-CA",{timeZone,hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"});
  const parts=Object.fromEntries(fmt.formatToParts(guess).map(p=>[p.type,p.value])) as Record<string,string>;
  const n=(k:string)=>Number(parts[k]??"0");
  const asLocal=Date.UTC(n("year"),n("month")-1,n("day"),n("hour"),n("minute"),n("second"));
  const offset=asLocal-guess.getTime();
  return new Date(guess.getTime()-offset);
}
/** Half-open [start,end) UTC bounds for an inclusive local date range. */
export function rangeBoundsUtc(r:DateRange,timeZone:string):{start:string;end:string}{
  const next=new Date(Date.parse(r.to)+86_400_000).toISOString().slice(0,10);
  return{start:localDayStartUtc(r.from,timeZone).toISOString(),end:localDayStartUtc(next,timeZone).toISOString()};
}
