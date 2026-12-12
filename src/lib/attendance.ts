/** Attendance classification mirroring the database view v_attendance_reconciliation. */
export type AttendanceState="cancelled"|"absent_recorded"|"late"|"attended"|"upcoming"|"awaiting_clock_in"|"missing";
export type VerificationLevel="self_reported"|"gps_assisted"|"supervisor_verified";
export function classifyAttendance(i:{shiftStart:Date;now:Date;graceMinutes:number;cancelled?:boolean;recordedAbsent?:boolean;clockIn?:Date|null;lateMinutes?:number}):AttendanceState{
  if(i.cancelled)return "cancelled";
  if(i.recordedAbsent)return "absent_recorded";
  if(i.clockIn)return (i.lateMinutes??0)>0?"late":"attended";
  if(i.now<i.shiftStart)return "upcoming";
  if(i.now.getTime()<=i.shiftStart.getTime()+i.graceMinutes*60_000)return "awaiting_clock_in";
  return "missing";
}
export function lateMinutes(shiftStart:Date,clockIn:Date,graceMinutes:number):number{
  const lateMs=clockIn.getTime()-shiftStart.getTime();
  return lateMs>graceMinutes*60_000?Math.ceil(lateMs/60_000):0;
}
export const verificationLabels:Record<VerificationLevel,string>={
  self_reported:"Self-reported (not independently verified)",
  gps_assisted:"GPS-assisted (device-reported location within site geofence)",
  supervisor_verified:"Supervisor verified"};
