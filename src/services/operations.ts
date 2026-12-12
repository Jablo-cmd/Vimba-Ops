/**
 * Operational service layer. Every mutation that has business rules calls a database RPC, so authorisation, tenant scoping,
 * server timestamps and audit recording are enforced in PostgreSQL. This file only validates input shape and maps errors.
 */
import {requireSupabase} from "../lib/supabase";
import {getMyProfile} from "./api";
import {newEventId,type QueuedScan} from "../lib/offlineQueue";

type Row=Record<string,unknown>;
type PgError={message:string;code?:string}|null;
const db=()=>requireSupabase();
function ok<T>(res:{data:T|null;error:PgError}):T{if(res.error)throw new Error(res.error.message);return res.data as T}
/** Reads every page of a query (no silent truncation at the 1000-row API default). */
export async function fetchAll<T=Row>(build:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:PgError}>,pageSize=1000,maxRows=50_000):Promise<T[]>{
  const out:T[]=[];
  for(let from=0;from<maxRows;from+=pageSize){
    const page=ok(await build(from,from+pageSize-1))??[];
    out.push(...page);
    if(page.length<pageSize)return out;
  }
  throw new Error(`Result exceeds ${maxRows} rows; narrow the date range.`);
}
async function tenantId(){const p=await getMyProfile();if(!p?.tenant_id)throw new Error("Your account is not linked to a tenant.");return p.tenant_id}
const rpc=async<T=Row>(fn:string,args:Record<string,unknown>={}):Promise<T>=>ok(await db().rpc(fn,args) as {data:T|null;error:PgError});

// ------------------------------------------------------------------ module 1: clients, sites, posts, contracts
export type ClientInput={name:string;account_number?:string|null;billing_email?:string|null;phone?:string|null;address?:string|null;notes?:string|null};
export async function listClients(){return fetchAll((a,b)=>db().from("clients").select("id,name,status,account_number,billing_email,phone,address,notes,created_at").order("name").range(a,b))}
export async function saveClient(input:ClientInput,id?:string){
  const t=await tenantId();
  const q=id?db().from("clients").update(input).eq("id",id):db().from("clients").insert({...input,tenant_id:t});
  return ok(await q.select("id").single());
}
export async function setRecordStatus(table:"clients"|"sites"|"posts",id:string,status:"active"|"inactive"){ok(await db().from(table).update({status}).eq("id",id).select("id").single())}
export type SiteInput={name:string;client_id?:string|null;contract_id?:string|null;address_line?:string|null;city?:string|null;province?:string|null;postal_code?:string|null;latitude?:number|null;longitude?:number|null;geofence_radius_m?:number|null;operating_hours?:string|null;site_manager?:string|null;instructions?:string|null;risk_notes?:string|null};
export async function listSites(){return fetchAll((a,b)=>db().from("sites").select("id,name,status,client_id,contract_id,address_line,city,province,postal_code,latitude,longitude,geofence_radius_m,operating_hours,site_manager,instructions,risk_notes,created_at").order("name").range(a,b))}
export async function saveSite(input:SiteInput,id?:string){
  const t=await tenantId();
  const q=id?db().from("sites").update(input).eq("id",id):db().from("sites").insert({...input,tenant_id:t});
  return ok(await q.select("id").single());
}
export type PostInput={name:string;site_id:string;post_type?:string;required_staff?:number;instructions?:string|null};
export async function listPosts(){return fetchAll((a,b)=>db().from("posts").select("id,name,status,site_id,post_type,required_staff,instructions").order("name").range(a,b))}
export async function savePost(input:PostInput,id?:string){
  const t=await tenantId();
  const q=id?db().from("posts").update(input).eq("id",id):db().from("posts").insert({...input,tenant_id:t});
  return ok(await q.select("id").single());
}
export async function listContracts(){return fetchAll((a,b)=>db().from("contracts").select("id,client_id,contract_number,start_date,end_date,status,sla_incident_response_minutes,sla_incident_resolution_hours,sla_attendance_target_pct").order("contract_number").range(a,b))}
export type ContractInput={client_id:string;contract_number:string;start_date:string;end_date?:string|null;sla_incident_response_minutes?:number|null;sla_incident_resolution_hours?:number|null;sla_attendance_target_pct?:number|null};
export async function saveContract(input:ContractInput,id?:string){
  const t=await tenantId();
  const q=id?db().from("contracts").update(input).eq("id",id):db().from("contracts").insert({...input,tenant_id:t});
  return ok(await q.select("id").single());
}

// ------------------------------------------------------------------ module 2: workforce
export type EmployeeInput={employee_number:string;full_name:string;rank?:string|null;email?:string|null;phone?:string|null;department?:string|null;site_id?:string|null;hire_date?:string|null};
export async function listEmployees(){return fetchAll((a,b)=>db().from("employees").select("id,employee_number,full_name,rank,email,phone,department,site_id,employment_status,onboarding_status,hire_date,termination_date").order("employee_number").range(a,b))}
export async function saveEmployee(input:EmployeeInput,id?:string){
  const t=await tenantId();
  const q=id?db().from("employees").update(input).eq("id",id):db().from("employees").insert({...input,tenant_id:t});
  return ok(await q.select("id").single());
}
export const offboardEmployee=(id:string,date:string,reason:string)=>rpc("employee_offboard",{p_employee_id:id,p_termination_date:date,p_reason:reason});
export async function listNextOfKin(employeeId:string){return ok(await db().from("employee_next_of_kin").select("id,full_name,relationship,phone").eq("employee_id",employeeId))??[]}
export async function addNextOfKin(employeeId:string,v:{full_name:string;relationship:string;phone:string}){ok(await db().from("employee_next_of_kin").insert({...v,employee_id:employeeId,tenant_id:await tenantId()}).select("id").single())}
export async function listEmploymentHistory(employeeId:string){return ok(await db().from("employment_history").select("id,event_type,effective_date,details,created_at").eq("employee_id",employeeId).order("created_at",{ascending:false}))??[]}
export async function listProfiles(){return fetchAll((a,b)=>db().from("profiles").select("user_id,full_name,role,status,employee_id,client_id").order("full_name").range(a,b))}

// ------------------------------------------------------------------ module 3: rostering
export type ShiftCoverageRow={shift_id:string;site_id:string;post_id:string|null;starts_at:string;ends_at:string;status:string;required_staff:number;assigned_staff:number;shortage:number;is_future:boolean;is_understaffed:boolean};
export async function listShiftCoverage(range:{start:string;end:string}){
  return fetchAll<ShiftCoverageRow>((a,b)=>db().from("v_shift_coverage").select("*").gte("starts_at",range.start).lt("starts_at",range.end).order("starts_at").range(a,b));
}
export async function createShift(v:{site_id:string;post_id?:string|null;starts_at:string;ends_at:string;required_staff:number}){return ok(await db().from("shifts").insert({...v,tenant_id:await tenantId()}).select("id").single())}
export async function listAssignments(shiftIds:string[]){
  if(!shiftIds.length)return [];
  return fetchAll((a,b)=>db().from("shift_assignments").select("id,shift_id,employee_id,assignment_status").in("shift_id",shiftIds).eq("assignment_status","assigned").range(a,b));
}
export async function assignEmployee(shiftId:string,employeeId:string){ok(await db().from("shift_assignments").insert({shift_id:shiftId,employee_id:employeeId,tenant_id:await tenantId()}).select("id").single())}
export const cancelShift=(id:string,reason:string)=>rpc("shift_cancel",{p_shift_id:id,p_reason:reason});
export const replaceAssignment=(shiftId:string,oldEmp:string,newEmp:string,reason:string)=>rpc("shift_replace_assignment",{p_shift_id:shiftId,p_old_employee:oldEmp,p_new_employee:newEmp,p_reason:reason});
export const generateRecurring=(v:{site_id:string;post_id?:string|null;from:string;to:string;start_time:string;duration_minutes:number;weekdays:number[];required_staff:number})=>
  rpc<number>("shifts_generate_recurring",{p_site_id:v.site_id,p_post_id:v.post_id??null,p_from:v.from,p_to:v.to,p_start_time:v.start_time,p_duration_minutes:v.duration_minutes,p_weekdays:v.weekdays,p_required_staff:v.required_staff});
export interface WeeklyHours{employee_id:string;week_start:string;scheduled_hours:number;overtime_hours:number}
export async function listWeeklyHours(){return fetchAll<WeeklyHours>((a,b)=>db().from("v_employee_weekly_hours").select("*").order("week_start",{ascending:false}).range(a,b))}

// ------------------------------------------------------------------ module 4: attendance
export type Position={lat:number;lng:number;accuracy:number};
/** Returns the device position, or null when unavailable/denied. Never fabricates a location. */
export function getPosition(timeoutMs=10_000):Promise<Position|null>{
  return new Promise(resolve=>{
    if(!("geolocation" in navigator))return resolve(null);
    navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy}),()=>resolve(null),{enableHighAccuracy:true,timeout:timeoutMs,maximumAge:0});
  });
}
export async function clockIn(shiftId?:string|null,pos?:Position|null){return rpc("attendance_clock_in",{p_shift_id:shiftId??null,p_lat:pos?.lat??null,p_lng:pos?.lng??null,p_accuracy_m:pos?.accuracy??null})}
export async function clockOut(pos?:Position|null){return rpc("attendance_clock_out",{p_lat:pos?.lat??null,p_lng:pos?.lng??null})}
export const verifyAttendance=(id:string)=>rpc("attendance_supervisor_verify",{p_attendance_id:id});
export const correctAttendance=(id:string,clockInAt:string|null,clockOutAt:string|null,reason:string)=>rpc("attendance_correct",{p_attendance_id:id,p_clock_in:clockInAt,p_clock_out:clockOutAt,p_reason:reason});
export const markMissed=(shiftId:string,employeeId:string,reason:string)=>rpc("attendance_mark_missed",{p_shift_id:shiftId,p_employee_id:employeeId,p_reason:reason});
export type ReconRow={tenant_id:string;shift_id:string;site_id:string;starts_at:string;ends_at:string;employee_id:string;attendance_id:string|null;clock_in:string|null;clock_out:string|null;late_minutes:number|null;verification_level:string|null;exception_reason:string|null;state:string};
export async function listReconciliation(range:{start:string;end:string}){return fetchAll<ReconRow>((a,b)=>db().from("v_attendance_reconciliation").select("*").gte("starts_at",range.start).lt("starts_at",range.end).order("starts_at",{ascending:false}).range(a,b))}
export async function listMyAttendance(){return fetchAll((a,b)=>db().from("attendance").select("id,attendance_date,clock_in,clock_out,status,verification_level,late_minutes,exception_reason,shift_id,employee_id").order("clock_in",{ascending:false,nullsFirst:false}).range(a,Math.min(b,a+199)),200,200)}
export async function listMyShifts(){
  const now=Date.now();const start=new Date(now-12*3600_000).toISOString(),end=new Date(now+48*3600_000).toISOString();
  return fetchAll((a,b)=>db().from("shifts").select("id,site_id,starts_at,ends_at,status").gte("ends_at",start).lt("starts_at",end).neq("status","cancelled").order("starts_at").range(a,b));
}

// ------------------------------------------------------------------ module 5: patrols
export interface Route{id:string;name:string;site_id:string;status:string;description:string|null}
export async function listRoutes(){return fetchAll<Route>((a,b)=>db().from("patrol_routes").select("id,name,site_id,status,description").order("name").range(a,b))}
export async function saveRoute(v:{name:string;site_id:string;description?:string|null},id?:string){
  const t=await tenantId();const q=id?db().from("patrol_routes").update(v).eq("id",id):db().from("patrol_routes").insert({...v,tenant_id:t});return ok(await q.select("id").single());
}
export type Checkpoint={id:string;route_id:string;name:string;sequence_no:number;verification_type:"gps"|"qr";latitude:number|null;longitude:number|null;radius_m:number;expected_offset_minutes:number|null;grace_minutes:number;mandatory:boolean;status:string};
export async function listCheckpoints(routeId?:string){return fetchAll<Checkpoint>((a,b)=>{let q=db().from("patrol_checkpoints").select("id,route_id,name,sequence_no,verification_type,latitude,longitude,radius_m,expected_offset_minutes,grace_minutes,mandatory,status").order("sequence_no");if(routeId)q=q.eq("route_id",routeId);return q.range(a,b)})}
export async function saveCheckpoint(v:{route_id:string;name:string;sequence_no:number;latitude:number;longitude:number;radius_m:number;expected_offset_minutes?:number|null;mandatory:boolean},id?:string){
  const t=await tenantId();const q=id?db().from("patrol_checkpoints").update(v).eq("id",id):db().from("patrol_checkpoints").insert({...v,verification_type:"gps",tenant_id:t});return ok(await q.select("id").single());
}
export const setCheckpointQr=(id:string,token:string)=>rpc("patrol_set_checkpoint_qr",{p_checkpoint_id:id,p_token:token});
export const assignPatrol=(routeId:string,employeeId:string,scheduledFor:string,dueAt?:string|null)=>rpc("patrol_assign",{p_route_id:routeId,p_employee_id:employeeId,p_scheduled_for:scheduledFor,p_due_at:dueAt??null});
export type PatrolRun={id:string;route_id:string;employee_id:string|null;status:string;scheduled_for:string|null;due_at:string|null;started_at:string|null;completed_at:string|null;missed_checkpoints:number|null;reviewed_at:string|null;review_notes:string|null};
export async function listRuns(limit=200){return ok(await db().from("patrol_runs").select("id,route_id,employee_id,status,scheduled_for,due_at,started_at,completed_at,missed_checkpoints,reviewed_at,review_notes").order("created_at",{ascending:false}).limit(limit)) as PatrolRun[]}
export const startPatrol=(id:string)=>rpc("patrol_start",{p_run_id:id});
export const completePatrol=(id:string)=>rpc<PatrolRun>("patrol_complete",{p_run_id:id});
export const reviewPatrol=(id:string,notes:string)=>rpc("patrol_review",{p_run_id:id,p_notes:notes});
export function buildScan(runId:string,checkpointId:string,method:"gps"|"qr",pos:Position|null,qrToken?:string):QueuedScan{
  return{clientEventId:newEventId(),runId,checkpointId,observedAt:new Date().toISOString(),method,lat:pos?.lat,lng:pos?.lng,accuracyM:pos?.accuracy,qrToken};
}
/** Sends one queued scan. Business rejections are returned (and shown to the user); transport failures throw so the queue retries. */
export async function sendScan(e:QueuedScan):Promise<"ok"|{rejected:string}>{
  let res;
  try{res=await db().rpc("patrol_record_scan",{p_run_id:e.runId,p_checkpoint_id:e.checkpointId,p_client_event_id:e.clientEventId,p_observed_at:e.observedAt,p_method:e.method,p_lat:e.lat??null,p_lng:e.lng??null,p_accuracy_m:e.accuracyM??null,p_qr_token:e.qrToken??null,p_evidence_path:e.evidencePath??null})}
  catch{throw new Error("Network error")}
  if(!res.error)return "ok";
  const m=res.error.message;
  if(/fetch|network|timeout|failed to/i.test(m)||res.error.code==="")throw new Error(m);
  return{rejected:m};
}
export type CheckpointState={run_id:string;checkpoint_id:string;sequence_no:number;checkpoint_name:string;mandatory:boolean;state:"verified"|"missed"|"unverified_attempt"|"pending";late:boolean;attempted:boolean};
export async function listCheckpointStates(runIds:string[]){if(!runIds.length)return [];return fetchAll<CheckpointState>((a,b)=>db().from("v_patrol_checkpoint_status").select("run_id,checkpoint_id,sequence_no,checkpoint_name,mandatory,state,late,attempted").in("run_id",runIds).order("sequence_no").range(a,b))}
export async function listRunEvents(runId:string){return ok(await db().from("patrol_checkpoint_events").select("id,checkpoint_id,received_at,observed_at,verification_method,verified,distance_m,exception_reason,evidence_path").eq("run_id",runId).order("received_at"))??[]}

// ------------------------------------------------------------------ module 6: incidents + occurrence book
export type Incident={id:string;reference_no:string|null;title:string;description:string;severity:string;category:string;status:string;site_id:string|null;post_id:string|null;reported_by:string|null;assigned_to:string|null;occurred_at:string;created_at:string;resolution:string|null;supervisor_review:string|null;actions_taken:string|null;evidence_paths:string[]};
const INCIDENT_COLS="id,reference_no,title,description,severity,category,status,site_id,post_id,reported_by,assigned_to,occurred_at,created_at,resolution,supervisor_review,actions_taken,evidence_paths";
export async function listIncidents(range?:{start:string;end:string}){return fetchAll<Incident>((a,b)=>{let q=db().from("incidents").select(INCIDENT_COLS).order("occurred_at",{ascending:false});if(range)q=q.gte("occurred_at",range.start).lt("occurred_at",range.end);return q.range(a,b)})}
export async function reportIncident(v:{title:string;description:string;severity:"low"|"medium"|"high"|"critical";category:string;site_id?:string|null;post_id?:string|null;occurred_at?:string;witnesses?:{name:string;contact?:string}[]}){
  const p=await getMyProfile();if(!p?.tenant_id)throw new Error("Your account is not linked to a tenant.");
  return ok<{id:string;reference_no:string}>(await db().from("incidents").insert({...v,tenant_id:p.tenant_id,reported_by:p.user_id,status:"open"}).select("id,reference_no").single());
}
export type IncidentEvent={id:string;event_type:string;from_status:string|null;to_status:string|null;note:string|null;actor_user_id:string|null;created_at:string};
export async function listIncidentEvents(id:string){return ok(await db().from("incident_events").select("id,event_type,from_status,to_status,note,actor_user_id,created_at").eq("incident_id",id).order("created_at"))as IncidentEvent[]}
export const transitionIncident=(id:string,to:string,note?:string,resolution?:string)=>rpc("incident_transition",{p_incident_id:id,p_to_status:to,p_note:note??null,p_resolution:resolution??null});
export const assignIncident=(id:string,userId:string,note?:string)=>rpc("incident_assign",{p_incident_id:id,p_user_id:userId,p_note:note??null});
export const addIncidentEvent=(id:string,type:"investigation_note"|"corrective_action"|"review"|"evidence_added",note:string|null,path?:string)=>rpc("incident_add_event",{p_incident_id:id,p_event_type:type,p_note:note,p_evidence_path:path??null});
export type ObEntry={id:string;site_id:string;entry_no:number;occurred_at:string;category:string;body:string;entered_by:string;incident_id:string|null;corrects_entry_id:string|null};
export async function listObEntries(siteId:string,limit=200){return ok(await db().from("occurrence_book_entries").select("id,site_id,entry_no,occurred_at,category,body,entered_by,incident_id,corrects_entry_id").eq("site_id",siteId).order("entry_no",{ascending:false}).limit(limit)) as ObEntry[]}
export const addObEntry=(siteId:string,body:string,category="general",incidentId?:string|null,corrects?:string|null)=>rpc("ob_add_entry",{p_site_id:siteId,p_body:body,p_category:category,p_incident_id:incidentId??null,p_corrects:corrects??null});
export const verifyObChain=(siteId:string)=>rpc<number>("ob_verify_chain",{p_site_id:siteId});

// ------------------------------------------------------------------ documents (private storage, tenant-prefixed)
const BUCKET="vimba-private-documents";
export const ALLOWED_DOC_TYPES=["application/pdf","image/jpeg","image/png","image/webp"];
export const MAX_DOC_BYTES=10*1024*1024;
export function validateUpload(file:{type:string;size:number}):string|null{
  if(!ALLOWED_DOC_TYPES.includes(file.type))return "Only PDF, JPEG, PNG or WebP files are accepted.";
  if(file.size>MAX_DOC_BYTES)return "Files must be 10 MB or smaller.";
  if(file.size===0)return "The file is empty.";
  return null;
}
export function safeFileName(name:string){return name.normalize("NFKD").replace(/[^\w.-]+/g,"_").replace(/^\.+/,"").slice(-80)||"file"}
export async function uploadDocument(file:File,folder:string):Promise<string>{
  const bad=validateUpload(file);if(bad)throw new Error(bad);
  const path=`${await tenantId()}/${folder}/${newEventId()}-${safeFileName(file.name)}`;
  const {error}=await db().storage.from(BUCKET).upload(path,file,{contentType:file.type,upsert:false});
  if(error)throw new Error(error.message);
  return path;
}
export async function documentUrl(path:string){const {data,error}=await db().storage.from(BUCKET).createSignedUrl(path,60);if(error||!data)throw new Error(error?.message??"Unable to open document");return data.signedUrl}

// ------------------------------------------------------------------ module 7: compliance
export type ComplianceRow={id:string;employee_id:string|null;site_id:string|null;requirement_id:string|null;subject_name:string;document_type:string;document_number:string|null;issue_date:string|null;expiry_date:string|null;storage_path:string|null;verification_status:string;effective_status:string;days_to_expiry:number|null;responsible_user_id:string|null;superseded_by:string|null};
export async function listCompliance(){return fetchAll<ComplianceRow>((a,b)=>db().from("v_compliance_status").select("id,employee_id,site_id,requirement_id,subject_name,document_type,document_number,issue_date,expiry_date,storage_path,verification_status,effective_status,days_to_expiry,responsible_user_id,superseded_by").order("expiry_date",{nullsFirst:false}).range(a,b))}
export type Gap={tenant_id:string;requirement_id:string;requirement_name:string;subject_type:"employee"|"site";subject_id:string;subject_name:string;gap:"missing"|"expired"|"unverified"};
export async function listGaps(){return fetchAll<Gap>((a,b)=>db().from("v_compliance_gaps").select("*").range(a,b))}
export async function listRequirements(){return fetchAll((a,b)=>db().from("compliance_requirements").select("id,name,document_type,applies_to,client_id,site_id,mandatory,warning_days,validity_months,status,description").order("name").range(a,b))}
export async function saveRequirement(v:{name:string;document_type:string;applies_to:"employee"|"site";client_id?:string|null;site_id?:string|null;mandatory:boolean;warning_days?:number|null;validity_months?:number|null;description?:string|null},id?:string){
  const t=await tenantId();const q=id?db().from("compliance_requirements").update(v).eq("id",id):db().from("compliance_requirements").insert({...v,tenant_id:t});return ok(await q.select("id").single());
}
export async function addComplianceItem(v:{employee_id?:string|null;site_id?:string|null;requirement_id?:string|null;subject_name:string;document_type:string;document_number?:string|null;issue_date?:string|null;expiry_date?:string|null;storage_path?:string|null;responsible_user_id?:string|null}){
  return ok(await db().from("compliance_items").insert({...v,tenant_id:await tenantId()}).select("id").single());
}
export const verifyCompliance=(id:string,approve:boolean,notes?:string)=>rpc("compliance_verify",{p_item_id:id,p_approve:approve,p_notes:notes??null});
export const renewCompliance=(id:string,issue:string,expiry:string,docNo?:string|null,path?:string|null)=>rpc("compliance_renew",{p_old_item_id:id,p_issue_date:issue,p_expiry_date:expiry,p_document_number:docNo??null,p_storage_path:path??null});
export const generateExpiryNotifications=()=>rpc<number>("compliance_generate_expiry_notifications");

// ------------------------------------------------------------------ notifications
export type Notification={id:string;type:string;title:string;message:string;severity:string;entity_type:string|null;entity_id:string|null;read_at:string|null;created_at:string};
export async function listNotifications(limit=50){return ok(await db().from("notifications").select("id,type,title,message,severity,entity_type,entity_id,read_at,created_at").order("created_at",{ascending:false}).limit(limit)) as Notification[]}
export async function unreadCount(){const r=await db().from("notifications").select("id",{count:"exact",head:true}).is("read_at",null);if(r.error)throw new Error(r.error.message);return r.count??0}
export async function markRead(id:string){ok(await db().from("notifications").update({read_at:new Date().toISOString()}).eq("id",id).select("id").single())}
export const markAllRead=()=>rpc<number>("notifications_mark_all_read");

// ------------------------------------------------------------------ dashboard / analytics
export type Analytics={tenant_id:string;tenant_name:string;active_sites:number;active_employees:number;on_duty_today:number;open_incidents:number;compliance_exceptions:number;attendance_exceptions:number;patrols_completed_24h:number};
export async function getAnalytics():Promise<Analytics|null>{const r=ok(await db().from("v_operational_analytics").select("*").limit(1)) as Analytics[];return r[0]??null}
export interface TenantSettings{id:string;name:string;timezone:string;min_rest_hours:number;late_grace_minutes:number;weekly_overtime_threshold_hours:number;compliance_warning_days:number;geofence_default_radius_m:number}
export async function tenantSettings(){const t=await tenantId();return ok<TenantSettings>(await db().from("tenants").select("id,name,timezone,min_rest_hours,late_grace_minutes,weekly_overtime_threshold_hours,compliance_warning_days,geofence_default_radius_m").eq("id",t).single())}
export async function incidentSla(){return fetchAll((a,b)=>db().from("v_incident_sla").select("*").range(a,b))}

// ------------------------------------------------------------------ user administration / audit
export interface UserRow{user_id:string;full_name:string;role:string;status:string;employee_id:string|null;client_id:string|null}
export async function listUsers(){return fetchAll<UserRow>((a,b)=>db().from("profiles").select("user_id,full_name,role,status,employee_id,client_id").order("full_name").range(a,b))}
export const adminUpdateProfile=(userId:string,v:{role?:string;status?:string;employeeId?:string|null;clientId?:string|null})=>
  rpc("admin_update_profile",{p_user_id:userId,p_role:v.role??null,p_status:v.status??null,p_employee_id:v.employeeId??null,p_client_id:v.clientId??null,p_set_employee:v.employeeId!==undefined,p_set_client:v.clientId!==undefined});
export interface AuditRow{id:string;created_at:string;actor_user_id:string|null;actor_role:string|null;action:string;entity_type:string|null;entity_id:string|null}
export async function listAudit(limit=200){return ok<AuditRow[]>(await db().from("audit_log").select("id,created_at,actor_user_id,actor_role,action,entity_type,entity_id").order("created_at",{ascending:false}).limit(limit))}
