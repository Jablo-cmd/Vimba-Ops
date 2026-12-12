import {useState} from "react";
import {Download,Plus,Repeat} from "lucide-react";
import {Button,Input,Select} from "../components/ui";
import {AsyncBoundary,Badge,DataTable,Field,Form,Modal,Notice,PageHeader,Section,useLoad} from "../components/kit";
import {useLookups} from "../components/lookups";
import {can} from "../lib/roles";
import type {Profile} from "../types";
import {rangeBoundsUtc,validateRange} from "../lib/dateRange";
import {shiftTimes,firstError} from "../lib/validation";
import {downloadCsv,toCsv} from "../lib/csv";
import {assignEmployee,cancelShift,createShift,generateRecurring,listAssignments,listEmployees,listPosts,listShiftCoverage,listSites,listWeeklyHours,replaceAssignment,type ShiftCoverageRow} from "../services/operations";

const iso=(d:Date)=>d.toISOString().slice(0,10);
const WEEKDAYS=[[1,"Mon"],[2,"Tue"],[3,"Wed"],[4,"Thu"],[5,"Fri"],[6,"Sat"],[7,"Sun"]] as const;

export default function RosterPage({profile}:{profile:Profile}){
  const write=can(profile.role,"roster");const look=useLookups();const tz=look.data?.tz??"Africa/Johannesburg";
  const[range,setRange]=useState({from:iso(new Date()),to:iso(new Date(Date.now()+6*86400000))});const[applied,setApplied]=useState(range);const rErr=validateRange(applied,92);
  const data=useLoad(async()=>{if(rErr)return{shifts:[] as ShiftCoverageRow[],assignments:[] as Record<string,unknown>[]};const shifts=await listShiftCoverage(rangeBoundsUtc(applied,tz));return{shifts,assignments:await listAssignments(shifts.map(s=>s.shift_id))}},[applied.from,applied.to,tz]);
  const hours=useLoad(listWeeklyHours,[]);
  const[panel,setPanel]=useState<null|"shift"|"recurring"|{assign:ShiftCoverageRow}|{replace:ShiftCoverageRow}|{cancel:ShiftCoverageRow}>(null);
  const[msg,setMsg]=useState<{k:"success"|"error";t:string}|null>(null);
  const done=async(m:string)=>{setPanel(null);setMsg({k:"success",t:m});await data.reload();await hours.reload()};
  const assignedTo=(id:string)=>(data.data?.assignments??[]).filter(a=>a.shift_id===id).map(a=>look.data?.employees.get(String(a.employee_id))??"?");
  const short=(data.data?.shifts??[]).filter(s=>s.is_understaffed&&s.status!=="cancelled");
  const settings=look.data?.settings;const ot=(hours.data??[]).filter(h=>Number(h.overtime_hours)>0);
  function exportCsv(){downloadCsv(`roster_${applied.from}_${applied.to}.csv`,toCsv((data.data?.shifts??[]).map(s=>({...s,site:look.data?.sites.get(s.site_id)??s.site_id,assigned:assignedTo(s.shift_id).join("; ")})),[{key:"site",label:"Site"},{key:"starts_at",label:"Start (UTC)"},{key:"ends_at",label:"End (UTC)"},{key:"status",label:"Status"},{key:"required_staff",label:"Required"},{key:"assigned_staff",label:"Assigned"},{key:"shortage",label:"Shortage"},{key:"assigned",label:"Employees"}]))}
  return <div className="space-y-6"><PageHeader eyebrow="Workforce scheduling" title="Rostering" description={`Overlaps, rest periods (${settings?.min_rest_hours??"configured"} h), approved leave and over-assignment are rejected by the database, including when two supervisors act at the same time. Times shown in your browser zone; recurring shifts follow ${tz}.`}
    actions={<><Button onClick={exportCsv} disabled={!data.data?.shifts.length} className="bg-white !text-slate-800 ring-1 ring-slate-200"><Download size={16}/>CSV</Button>{write&&<><Button onClick={()=>setPanel("recurring")} className="bg-white !text-slate-800 ring-1 ring-slate-200"><Repeat size={16}/>Recurring</Button><Button onClick={()=>setPanel("shift")}><Plus size={16}/>New shift</Button></>}</>}/>
    {msg&&<Notice kind={msg.k} onClose={()=>setMsg(null)}>{msg.t}</Notice>}
    <div className="flex flex-wrap items-end gap-3"><Field label="From">{id=><Input id={id} type="date" value={range.from} onChange={e=>setRange({...range,from:e.target.value})}/>}</Field><Field label="To" error={rErr}>{id=><Input id={id} type="date" value={range.to} onChange={e=>setRange({...range,to:e.target.value})}/>}</Field><Button onClick={()=>setApplied(range)} disabled={!!validateRange(range,92)}>Apply</Button>
      {short.length>0&&<Badge kind="bad">{short.length} understaffed shift(s) in range</Badge>}{ot.length>0&&<Badge kind="warn">{ot.length} employee-week(s) over {settings?.weekly_overtime_threshold_hours??"threshold"} h</Badge>}</div>
    <Section title="Shifts"><AsyncBoundary state={data} isEmpty={d=>d.shifts.length===0} emptyTitle="No shifts in this range" emptyText={write?"Create a shift or generate a recurring schedule.":"Nothing is rostered in this range."}>{d=><DataTable rows={d.shifts} rowKey="shift_id" columns={[
      {key:"site_id",label:"Site",render:r=>look.data?.sites.get(String(r.site_id))??"—"},{key:"post_id",label:"Post",render:r=>look.data?.posts.get(String(r.post_id))??"—"},
      {key:"starts_at",label:"Start",render:r=>new Date(String(r.starts_at)).toLocaleString()},{key:"ends_at",label:"End",render:r=>new Date(String(r.ends_at)).toLocaleString()},
      {key:"cov",label:"Coverage",render:r=><Badge kind={r.status==="cancelled"?"muted":Number(r.shortage)>0?"bad":"ok"}>{r.status==="cancelled"?"cancelled":`${r.assigned_staff}/${r.required_staff}`}{r.is_future?"":" · past"}</Badge>},
      {key:"who",label:"Assigned",render:r=>assignedTo(String(r.shift_id)).join(", ")||"—"},
      {key:"_a",label:"",render:r=>{const s=r;return write&&s.status!=="cancelled"?<div className="flex gap-1"><button type="button" className="rounded-lg px-2 py-1 text-xs font-semibold text-cyan-700 hover:bg-slate-100" onClick={()=>setPanel({assign:s})}>Assign</button>{s.assigned_staff>0&&<button type="button" className="rounded-lg px-2 py-1 text-xs font-semibold hover:bg-slate-100" onClick={()=>setPanel({replace:s})}>Relief</button>}<button type="button" className="rounded-lg px-2 py-1 text-xs font-semibold text-red-700 hover:bg-slate-100" onClick={()=>setPanel({cancel:s})}>Cancel</button></div>:null}}]}/>}</AsyncBoundary></Section>
    {panel==="shift"&&<ShiftForm onClose={()=>setPanel(null)} onDone={done}/>}{panel==="recurring"&&<RecurringForm onClose={()=>setPanel(null)} onDone={done}/>}
    {typeof panel==="object"&&panel&&"assign" in panel&&<AssignForm shift={panel.assign} onClose={()=>setPanel(null)} onDone={done}/>}
    {typeof panel==="object"&&panel&&"replace" in panel&&<ReplaceForm shift={panel.replace} current={(data.data?.assignments??[]).filter(a=>a.shift_id===panel.replace.shift_id).map(a=>String(a.employee_id))} onClose={()=>setPanel(null)} onDone={done}/>}
    {typeof panel==="object"&&panel&&"cancel" in panel&&<CancelForm shift={panel.cancel} onClose={()=>setPanel(null)} onDone={done}/>}</div>;
}

function useOptions(){return useLoad(async()=>{const[sites,posts,employees]=await Promise.all([listSites(),listPosts(),listEmployees()]);return{sites,posts,employees:employees.filter(e=>e.employment_status==="active")}},[])}

function ShiftForm({onClose,onDone}:{onClose:()=>void;onDone:(m:string)=>Promise<void>}){
  const o=useOptions();const[v,setV]=useState({site_id:"",post_id:"",starts_at:"",ends_at:"",required_staff:"1"});
  return <Modal title="New shift" onClose={onClose}><AsyncBoundary state={o}>{opts=><Form submitLabel="Create shift" onSubmit={async()=>{
    const e=firstError(v.site_id?null:"Select a site.",shiftTimes(v.starts_at,v.ends_at),Number.isInteger(+v.required_staff)&&+v.required_staff>=1?null:"Required staff must be at least 1.");if(e)throw new Error(e);
    await createShift({site_id:v.site_id,post_id:v.post_id||null,starts_at:new Date(v.starts_at).toISOString(),ends_at:new Date(v.ends_at).toISOString(),required_staff:+v.required_staff});await onDone("Shift created.")}}>
    <Field label="Site *">{id=><Select id={id} value={v.site_id} onChange={e=>setV({...v,site_id:e.target.value,post_id:""})}><option value="">Select…</option>{opts.sites.map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</Select>}</Field>
    <Field label="Post">{id=><Select id={id} value={v.post_id} onChange={e=>setV({...v,post_id:e.target.value})}><option value="">Any</option>{opts.posts.filter(p=>p.site_id===v.site_id).map(p=><option key={String(p.id)} value={String(p.id)}>{String(p.name)}</option>)}</Select>}</Field>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="Starts *">{id=><Input id={id} type="datetime-local" value={v.starts_at} onChange={e=>setV({...v,starts_at:e.target.value})}/>}</Field><Field label="Ends *" hint="May be after midnight.">{id=><Input id={id} type="datetime-local" value={v.ends_at} onChange={e=>setV({...v,ends_at:e.target.value})}/>}</Field></div>
    <Field label="Required staff *">{id=><Input id={id} type="number" min={1} value={v.required_staff} onChange={e=>setV({...v,required_staff:e.target.value})}/>}</Field></Form>}</AsyncBoundary></Modal>;
}
function RecurringForm({onClose,onDone}:{onClose:()=>void;onDone:(m:string)=>Promise<void>}){
  const o=useOptions();const[v,setV]=useState({site_id:"",post_id:"",from:iso(new Date()),to:iso(new Date(Date.now()+13*86400000)),start_time:"06:00",hours:"12",staff:"1"});const[days,setDays]=useState<number[]>([1,2,3,4,5]);
  return <Modal title="Recurring schedule" onClose={onClose}><AsyncBoundary state={o}>{opts=><Form submitLabel="Generate shifts" onSubmit={async()=>{
    const e=firstError(v.site_id?null:"Select a site.",validateRange({from:v.from,to:v.to},92),days.length?null:"Choose at least one weekday.",+v.hours>0&&+v.hours<=24?null:"Duration must be between 0 and 24 hours.");if(e)throw new Error(e);
    const n=await generateRecurring({site_id:v.site_id,post_id:v.post_id||null,from:v.from,to:v.to,start_time:v.start_time,duration_minutes:Math.round(+v.hours*60),weekdays:days,required_staff:+v.staff});await onDone(`${n} shift(s) created (existing identical shifts were skipped).`)}}>
    <Field label="Site *">{id=><Select id={id} value={v.site_id} onChange={e=>setV({...v,site_id:e.target.value,post_id:""})}><option value="">Select…</option>{opts.sites.map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</Select>}</Field>
    <Field label="Post">{id=><Select id={id} value={v.post_id} onChange={e=>setV({...v,post_id:e.target.value})}><option value="">Any</option>{opts.posts.filter(p=>p.site_id===v.site_id).map(p=><option key={String(p.id)} value={String(p.id)}>{String(p.name)}</option>)}</Select>}</Field>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="From">{id=><Input id={id} type="date" value={v.from} onChange={e=>setV({...v,from:e.target.value})}/>}</Field><Field label="To (max 92 days)">{id=><Input id={id} type="date" value={v.to} onChange={e=>setV({...v,to:e.target.value})}/>}</Field>
      <Field label="Start time (company timezone)">{id=><Input id={id} type="time" value={v.start_time} onChange={e=>setV({...v,start_time:e.target.value})}/>}</Field><Field label="Duration (hours)">{id=><Input id={id} type="number" step="0.5" value={v.hours} onChange={e=>setV({...v,hours:e.target.value})}/>}</Field></div>
    <fieldset><legend className="mb-1 text-xs font-semibold text-slate-600">Weekdays</legend><div className="flex flex-wrap gap-2">{WEEKDAYS.map(([n,l])=><label key={n} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={days.includes(n)} onChange={e=>setDays(e.target.checked?[...days,n]:days.filter(d=>d!==n))}/>{l}</label>)}</div></fieldset>
    <Field label="Required staff per shift">{id=><Input id={id} type="number" min={1} value={v.staff} onChange={e=>setV({...v,staff:e.target.value})}/>}</Field></Form>}</AsyncBoundary></Modal>;
}
function AssignForm({shift,onClose,onDone}:{shift:ShiftCoverageRow;onClose:()=>void;onDone:(m:string)=>Promise<void>}){
  const o=useOptions();const[emp,setEmp]=useState("");
  return <Modal title="Assign employee" onClose={onClose}><AsyncBoundary state={o}>{opts=><Form submitLabel="Assign" onSubmit={async()=>{if(!emp)throw new Error("Select an employee.");await assignEmployee(shift.shift_id,emp);await onDone("Employee assigned.")}}>
    <p className="text-sm text-slate-500">{shift.assigned_staff} of {shift.required_staff} assigned. Conflicts are checked by the database when you save.</p>
    <Field label="Employee *">{id=><Select id={id} value={emp} onChange={e=>setEmp(e.target.value)}><option value="">Select…</option>{opts.employees.map(x=><option key={String(x.id)} value={String(x.id)}>{String(x.employee_number)} {String(x.full_name)}</option>)}</Select>}</Field></Form>}</AsyncBoundary></Modal>;
}
function ReplaceForm({shift,current,onClose,onDone}:{shift:ShiftCoverageRow;current:string[];onClose:()=>void;onDone:(m:string)=>Promise<void>}){
  const o=useOptions();const[oldE,setOld]=useState(current[0]??"");const[newE,setNew]=useState("");const[reason,setReason]=useState("");
  return <Modal title="Relief / replacement" onClose={onClose}><AsyncBoundary state={o}>{opts=><Form submitLabel="Replace" onSubmit={async()=>{if(!oldE||!newE)throw new Error("Select both employees.");if(reason.trim().length<3)throw new Error("Enter a reason.");await replaceAssignment(shift.shift_id,oldE,newE,reason.trim());await onDone("Relief assigned; the original assignment is kept as replaced for the record.")}}>
    <Field label="Replace *">{id=><Select id={id} value={oldE} onChange={e=>setOld(e.target.value)}>{current.map(c=><option key={c} value={c}>{opts.employees.find(x=>x.id===c)?.full_name as string??c}</option>)}</Select>}</Field>
    <Field label="With *">{id=><Select id={id} value={newE} onChange={e=>setNew(e.target.value)}><option value="">Select…</option>{opts.employees.filter(x=>!current.includes(String(x.id))).map(x=><option key={String(x.id)} value={String(x.id)}>{String(x.employee_number)} {String(x.full_name)}</option>)}</Select>}</Field>
    <Field label="Reason *">{id=><Input id={id} value={reason} onChange={e=>setReason(e.target.value)}/>}</Field></Form>}</AsyncBoundary></Modal>;
}
function CancelForm({shift,onClose,onDone}:{shift:ShiftCoverageRow;onClose:()=>void;onDone:(m:string)=>Promise<void>}){
  const[reason,setReason]=useState("");
  return <Modal title="Cancel this shift?" onClose={onClose}><Form submitLabel="Cancel shift" onSubmit={async()=>{if(reason.trim().length<3)throw new Error("A reason is required.");await cancelShift(shift.shift_id,reason.trim());await onDone("Shift cancelled and assignees notified.")}}>
    <p className="text-sm text-slate-600">{shift.assigned_staff} assigned employee(s) will be notified. The shift is kept in history as cancelled.</p>
    <Field label="Reason *">{id=><Input id={id} value={reason} onChange={e=>setReason(e.target.value)}/>}</Field></Form></Modal>;
}
