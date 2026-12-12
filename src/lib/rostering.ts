/** Rostering rules. These mirror the database trigger public.validate_shift_assignment (the database is authoritative). */
export type Interval={start:Date;end:Date};
export const HOUR_MS=3_600_000;
export function intervalsOverlap(a:Interval,b:Interval):boolean{return a.start<b.end&&a.end>b.start}
/** True when the gap between two non-overlapping shifts is shorter than the configured rest period. */
export function violatesRestPeriod(a:Interval,b:Interval,minRestHours:number):boolean{
  if(intervalsOverlap(a,b))return false;
  const gapMs=a.end<=b.start?b.start.getTime()-a.end.getTime():a.start.getTime()-b.end.getTime();
  return gapMs<minRestHours*HOUR_MS;
}
export type AssignmentProblem="overlap"|"rest_period"|null;
export function assignmentProblem(candidate:Interval,existing:Interval[],minRestHours:number):AssignmentProblem{
  if(existing.some(e=>intervalsOverlap(candidate,e)))return "overlap";
  if(existing.some(e=>violatesRestPeriod(candidate,e,minRestHours)))return "rest_period";
  return null;
}
export type Coverage={required:number;assigned:number;shortage:number;surplus:number;status:"covered"|"understaffed"|"overstaffed"};
export function shiftCoverage(required:number,assigned:number):Coverage{
  if(!Number.isInteger(required)||required<0||!Number.isInteger(assigned)||assigned<0)throw new RangeError("Counts must be non-negative integers");
  const shortage=Math.max(0,required-assigned),surplus=Math.max(0,assigned-required);
  return{required,assigned,shortage,surplus,status:shortage>0?"understaffed":surplus>0?"overstaffed":"covered"};
}
export function hoursBetween(i:Interval):number{return (i.end.getTime()-i.start.getTime())/HOUR_MS}
/** Overtime = hours beyond the tenant-configured weekly threshold. */
export function weeklyOvertime(shiftHours:number[],thresholdHours:number){
  const total=shiftHours.reduce((s,h)=>s+h,0);
  return{total:round2(total),overtime:round2(Math.max(0,total-thresholdHours)),threshold:thresholdHours};
}
const round2=(n:number)=>Math.round(n*100)/100;
