import {requireSupabase} from "../lib/supabase";
import {getMyProfile} from "./api";
import type {Row} from "./crud";

const db=()=>requireSupabase();

/* Roster assignments */
export async function listAssignments(shiftId:string):Promise<Row[]>{
  const{data,error}=await db().from("shift_assignments").select("id,employee_id,employees(full_name,employee_number)").eq("shift_id",shiftId);
  if(error)throw error;
  return data??[];
}
export async function assignEmployee(shiftId:string,employeeId:string){
  const profile=await getMyProfile();
  if(!profile?.tenant_id)throw new Error("No tenant.");
  const{error}=await db().from("shift_assignments").insert({tenant_id:profile.tenant_id,shift_id:shiftId,employee_id:employeeId});
  if(error)throw error;
}
export async function removeAssignment(id:string){
  const{error}=await db().from("shift_assignments").delete().eq("id",id);
  if(error)throw error;
}

/* Leave */
export type LeaveDecision="approved"|"rejected"|"cancelled";
export async function setLeaveStatus(id:string,status:LeaveDecision){
  const{error}=await db().from("leave_requests").update({status}).eq("id",id);
  if(error)throw error;
}

/* Incidents */
export const INCIDENT_STATUSES=["open","under_review","escalated","resolved","closed"] as const;
export async function setIncidentStatus(id:string,status:string){
  if(!(INCIDENT_STATUSES as readonly string[]).includes(status))throw new Error("Invalid status.");
  const{error}=await db().from("incidents").update({status}).eq("id",id);
  if(error)throw error;
}

/* Patrols */
export async function listPatrolRuns():Promise<Row[]>{
  const{data,error}=await db().from("patrol_runs").select("id,route_id,employee_id,status,started_at,completed_at").order("created_at",{ascending:false}).limit(100);
  if(error)throw error;
  return data??[];
}
export async function startPatrol(routeId:string){
  const profile=await getMyProfile();
  if(!profile?.tenant_id)throw new Error("No tenant.");
  const{error}=await db().from("patrol_runs").insert({tenant_id:profile.tenant_id,route_id:routeId,employee_id:profile.employee_id,status:"in_progress",started_at:new Date().toISOString()});
  if(error)throw error;
}
export async function completePatrol(runId:string){
  const{error}=await db().from("patrol_runs").update({status:"completed",completed_at:new Date().toISOString()}).eq("id",runId);
  if(error)throw error;
}

/* Attendance */
export async function clockOut(){
  const profile=await getMyProfile();
  if(!profile?.employee_id)throw new Error("Your account is not linked to an employee record.");
  const today=new Date().toISOString().slice(0,10);
  const{data,error}=await db().from("attendance").update({clock_out:new Date().toISOString(),status:"completed"}).eq("employee_id",profile.employee_id).eq("attendance_date",today).is("clock_out",null).select("id");
  if(error)throw error;
  if(!data?.length)throw new Error("No open attendance record for today.");
}

/* Notifications */
export async function listNotifications():Promise<Row[]>{
  const{data,error}=await db().from("notifications").select("id,title,message,read_at,created_at").order("created_at",{ascending:false}).limit(100);
  if(error)throw error;
  return data??[];
}
export async function unreadCount():Promise<number>{
  const{count,error}=await db().from("notifications").select("id",{count:"exact",head:true}).is("read_at",null);
  if(error)throw error;
  return count??0;
}
export async function markRead(id:string){
  const{error}=await db().from("notifications").update({read_at:new Date().toISOString()}).eq("id",id);
  if(error)throw error;
}
export async function markAllRead(){
  const{error}=await db().from("notifications").update({read_at:new Date().toISOString()}).is("read_at",null);
  if(error)throw error;
}
