import {useState} from "react";
import {CheckCircle2,Download,LogOut,ShieldCheck} from "lucide-react";
import {Button,Card,Input,Select} from "../components/ui";
import {AsyncBoundary,Badge,DataTable,Field,Form,Modal,Notice,PageHeader,Section,errorMessage,useLoad} from "../components/kit";
import {useLookups} from "../components/lookups";
import {can} from "../lib/roles";
import type {Profile} from "../types";
import {verificationLabels,type VerificationLevel} from "../lib/attendance";
import {rangeBoundsUtc,validateRange} from "../lib/dateRange";
import {downloadCsv,toCsv} from "../lib/csv";
import {clockIn,clockOut,correctAttendance,getPosition,listMyAttendance,listMyShifts,listReconciliation,markMissed,verifyAttendance,type ReconRow} from "../services/operations";

const stateKind={attended:"ok",late:"warn",missing:"bad",absent_recorded:"bad",upcoming:"muted",awaiting_clock_in:"info",cancelled:"muted"} as const;
const today=()=>new Date().toISOString().slice(0,10);

export default function AttendancePage({profile}:{profile:Profile}){
  const review=can(profile.role,"reviewAttendance");const hasEmployee=!!profile.employee_id;
  return <div className="space-y-6"><PageHeader eyebrow="Workforce control" title="Attendance" description="Times are recorded by the server, not the device. Location is device-reported and is never presented as independently verified."/>
    {hasEmployee&&<MyAttendance/>}{review&&<Reconciliation/>}
    {!hasEmployee&&!review&&<Card className="p-5 text-sm text-slate-500">Attendance is recorded by employees and reviewed by supervisors. Your account has neither role.</Card>}</div>;
}

function MyAttendance(){
  const shifts=useLoad(listMyShifts,[]);const mine=useLoad(listMyAttendance,[]);const look=useLookups();
  const[shiftId,setShiftId]=useState("");const[busy,setBusy]=useState(false);const[msg,setMsg]=useState<{k:"success"|"error";t:string}|null>(null);
  const open=mine.data?.find(r=>r.clock_in&&!r.clock_out);
  async function run(kind:"in"|"out"){
    if(busy)return;setBusy(true);setMsg(null);
    try{
      const pos=await getPosition();
      const r=(kind==="in"?await clockIn(shiftId||null,pos):await clockOut(pos)) as {verification_level?:string;exception_reason?:string|null;late_minutes?:number};
      const flags=[r.exception_reason?`Flags: ${r.exception_reason.replaceAll("_"," ")}.`:"",!pos?"Location was unavailable, so this entry is self-reported.":""].filter(Boolean).join(" ");
      setMsg({k:"success",t:`Clocked ${kind} at the server time shown below. ${flags}`});await Promise.all([mine.reload(),shifts.reload()]);
    }catch(e){setMsg({k:"error",t:errorMessage(e)})}finally{setBusy(false)}
  }
  return <Section title="My attendance" actions={open?<Button onClick={()=>void run("out")} disabled={busy}><LogOut size={16}/>{busy?"Working…":"Clock out"}</Button>:<Button onClick={()=>void run("in")} disabled={busy}><CheckCircle2 size={16}/>{busy?"Working…":"Clock in"}</Button>}>
    <div className="space-y-3 p-5">{msg&&<Notice kind={msg.k} onClose={()=>setMsg(null)}>{msg.t}</Notice>}
      {!open&&<Field label="Shift" hint="Leave on automatic to use the nearest assigned shift.">{id=><Select id={id} value={shiftId} onChange={e=>setShiftId(e.target.value)}><option value="">Automatic</option>{(shifts.data??[]).map(s=><option key={String(s.id)} value={String(s.id)}>{look.data?.sites.get(String(s.site_id))??"Site"} · {new Date(String(s.starts_at)).toLocaleString()}</option>)}</Select>}</Field>}
      {open&&<p className="text-sm">On duty since <b>{new Date(String(open.clock_in)).toLocaleString()}</b> <Badge kind="info">{verificationLabels[open.verification_level as VerificationLevel]??String(open.verification_level)}</Badge></p>}
      <AsyncBoundary state={mine} isEmpty={d=>d.length===0} emptyTitle="No attendance yet" emptyText="Clock in to start a record.">{d=><DataTable rows={d} columns={[{key:"clock_in",label:"Clock in",render:r=>r.clock_in?new Date(String(r.clock_in)).toLocaleString():"—"},{key:"clock_out",label:"Clock out",render:r=>r.clock_out?new Date(String(r.clock_out)).toLocaleString():"—"},{key:"status",label:"Status"},{key:"verification_level",label:"Verification",render:r=><Badge>{verificationLabels[r.verification_level as VerificationLevel]??String(r.verification_level)}</Badge>},{key:"exception_reason",label:"Flags"}]}/>}</AsyncBoundary></div></Section>;
}

function Reconciliation(){
  const look=useLookups();const tz=look.data?.tz??"Africa/Johannesburg";
  const[range,setRange]=useState({from:today(),to:today()});const[applied,setApplied]=useState(range);const rErr=validateRange(applied,92);
  const data=useLoad(async()=>rErr?[]:listReconciliation(rangeBoundsUtc(applied,tz)),[applied.from,applied.to,tz]);
  const[fix,setFix]=useState<ReconRow|null>(null);const[msg,setMsg]=useState<{k:"success"|"error";t:string}|null>(null);
  const counts=(data.data??[]).reduce<Record<string,number>>((a,r)=>(a[r.state]=(a[r.state]??0)+1,a),{});
  async function act(fn:()=>Promise<unknown>,ok:string){setMsg(null);try{await fn();setMsg({k:"success",t:ok});await data.reload()}catch(e){setMsg({k:"error",t:errorMessage(e)})}}
  function exportCsv(){const rows=(data.data??[]).map(r=>({...r,employee:look.data?.employees.get(r.employee_id)??r.employee_id,site:look.data?.sites.get(r.site_id)??r.site_id}));
    downloadCsv(`attendance_${applied.from}_${applied.to}.csv`,toCsv(rows,[{key:"site",label:"Site"},{key:"employee",label:"Employee"},{key:"starts_at",label:"Shift start (UTC)"},{key:"ends_at",label:"Shift end (UTC)"},{key:"state",label:"State"},{key:"clock_in",label:"Clock in (UTC)"},{key:"clock_out",label:"Clock out (UTC)"},{key:"late_minutes",label:"Late minutes"},{key:"verification_level",label:"Verification"},{key:"exception_reason",label:"Flags"}]))}
  return <Section title="Shift reconciliation" actions={<Button onClick={exportCsv} disabled={!data.data?.length} className="bg-white !text-slate-800 ring-1 ring-slate-200"><Download size={16}/>CSV</Button>}>
    <div className="space-y-4 p-5"><div className="flex flex-wrap items-end gap-3"><Field label="From">{id=><Input id={id} type="date" value={range.from} onChange={e=>setRange({...range,from:e.target.value})}/>}</Field><Field label="To" error={rErr}>{id=><Input id={id} type="date" value={range.to} onChange={e=>setRange({...range,to:e.target.value})}/>}</Field><Button onClick={()=>setApplied(range)} disabled={!!validateRange(range,92)}>Apply</Button></div>
      <div className="flex flex-wrap gap-2 text-xs">{["attended","late","missing","absent_recorded","awaiting_clock_in","upcoming"].map(s=><Badge key={s} kind={stateKind[s as keyof typeof stateKind]}>{s.replaceAll("_"," ")}: {counts[s]??0}</Badge>)}</div>
      {msg&&<Notice kind={msg.k} onClose={()=>setMsg(null)}>{msg.t}</Notice>}
      <AsyncBoundary state={data} isEmpty={d=>d.length===0} emptyTitle="No assigned shifts in this range" emptyText="Reconciliation compares each rostered employee with their recorded attendance.">{d=><DataTable rows={d} rowKey="attendance_id" columns={[
        {key:"site_id",label:"Site",render:r=>look.data?.sites.get(String(r.site_id))??"—"},{key:"employee_id",label:"Employee",render:r=>look.data?.employees.get(String(r.employee_id))??"—"},
        {key:"starts_at",label:"Shift",render:r=>`${new Date(String(r.starts_at)).toLocaleString()}`},{key:"state",label:"State",render:r=><Badge kind={stateKind[r.state as keyof typeof stateKind]}>{String(r.state).replaceAll("_"," ")}</Badge>},
        {key:"clock_in",label:"In",render:r=>r.clock_in?new Date(String(r.clock_in)).toLocaleTimeString():"—"},{key:"clock_out",label:"Out",render:r=>r.clock_out?new Date(String(r.clock_out)).toLocaleTimeString():"—"},
        {key:"verification_level",label:"Verification",render:r=>r.verification_level?<Badge>{verificationLabels[r.verification_level as VerificationLevel]}</Badge>:"—"},{key:"exception_reason",label:"Flags"},
        {key:"_a",label:"",render:r=>{const row=r;return <div className="flex gap-1">
          {row.attendance_id&&row.clock_in&&row.verification_level!=="supervisor_verified"&&<button type="button" className="rounded-lg px-2 py-1 text-xs font-semibold text-cyan-700 hover:bg-slate-100" onClick={()=>void act(()=>verifyAttendance(row.attendance_id!),"Attendance verified.")}><ShieldCheck className="inline" size={14}/> Verify</button>}
          {row.attendance_id&&<button type="button" className="rounded-lg px-2 py-1 text-xs font-semibold hover:bg-slate-100" onClick={()=>setFix(row)}>Correct</button>}
          {row.state==="missing"&&<button type="button" className="rounded-lg px-2 py-1 text-xs font-semibold text-red-700 hover:bg-slate-100" onClick={()=>setFix(row)}>Record missed</button>}</div>}}]}/>}</AsyncBoundary></div>
    {fix&&<CorrectionForm row={fix} onClose={()=>setFix(null)} onDone={async m=>{setFix(null);setMsg({k:"success",t:m});await data.reload()}}/>}</Section>;
}

const toLocalInput=(iso:string|null)=>iso?new Date(new Date(iso).getTime()-new Date(iso).getTimezoneOffset()*60000).toISOString().slice(0,16):"";
function CorrectionForm({row,onClose,onDone}:{row:ReconRow;onClose:()=>void;onDone:(m:string)=>Promise<void>}){
  const missed=!row.attendance_id;const[reason,setReason]=useState("");const[inAt,setInAt]=useState(toLocalInput(row.clock_in));const[outAt,setOutAt]=useState(toLocalInput(row.clock_out));
  return <Modal title={missed?"Record missed shift":"Correct attendance"} onClose={onClose}><Form submitLabel={missed?"Record":"Save correction"} onSubmit={async()=>{
    if(reason.trim().length<5)throw new Error("Enter a reason of at least 5 characters.");
    if(missed){await markMissed(row.shift_id,row.employee_id,reason.trim());await onDone("Missed shift recorded.")}
    else{await correctAttendance(row.attendance_id!,inAt?new Date(inAt).toISOString():null,outAt?new Date(outAt).toISOString():null,reason.trim());await onDone("Correction saved with the original times preserved.")}}}>
    {!missed&&<><Field label="Clock in (local)">{id=><Input id={id} type="datetime-local" value={inAt} onChange={e=>setInAt(e.target.value)}/>}</Field><Field label="Clock out (local)">{id=><Input id={id} type="datetime-local" value={outAt} onChange={e=>setOutAt(e.target.value)}/>}</Field></>}
    <Field label="Reason *" hint="Recorded in the audit trail.">{id=><Input id={id} value={reason} onChange={e=>setReason(e.target.value)}/>}</Field></Form></Modal>;
}
