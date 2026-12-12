import {useState} from "react";
import {Download,Printer} from "lucide-react";
import {Button,Input,Select} from "../components/ui";
import {Badge,DataTable,Field,Notice,PageHeader,Section,errorMessage} from "../components/kit";
import {useLookups} from "../components/lookups";
import type {Profile} from "../types";
import {downloadCsv,toCsv} from "../lib/csv";
import {rangeBoundsUtc,validateRange} from "../lib/dateRange";
import {incidentSla,listCompliance,listEmployees,listIncidents,listReconciliation,listRuns,listShiftCoverage,listWeeklyHours} from "../services/operations";

type R=Record<string,unknown>;
interface Def{id:string;label:string;note:string;run:(b:{start:string;end:string},l:ReturnType<typeof nameMaps>)=>Promise<{rows:R[];cols:{key:string;label:string}[]}>}
const nameMaps=(l:NonNullable<ReturnType<typeof useLookups>["data"]>)=>l;
const iso=(v:unknown)=>v?new Date(String(v)).toLocaleString():"";
const DEFS:Def[]=[
  {id:"attendance",label:"Attendance reconciliation",note:"Rostered shift vs recorded attendance. Verification level shows how each clock event was evidenced.",run:async(b,l)=>({rows:(await listReconciliation(b)).map(r=>({...r,employee:l.employees.get(r.employee_id)??r.employee_id,site:l.sites.get(r.site_id)??"",starts_at:iso(r.starts_at),clock_in:iso(r.clock_in),clock_out:iso(r.clock_out)})),cols:[{key:"employee",label:"Employee"},{key:"site",label:"Site"},{key:"starts_at",label:"Shift start"},{key:"clock_in",label:"Clock in"},{key:"clock_out",label:"Clock out"},{key:"late_minutes",label:"Late (min)"},{key:"verification_level",label:"Verification"},{key:"state",label:"State"},{key:"exception_reason",label:"Exception"}]})},
  {id:"rostering",label:"Shift coverage",note:"Required vs assigned staff per shift.",run:async(b,l)=>({rows:(await listShiftCoverage(b)).map(r=>({...r,site:l.sites.get(r.site_id)??"",starts_at:iso(r.starts_at),ends_at:iso(r.ends_at)})),cols:[{key:"site",label:"Site"},{key:"starts_at",label:"Start"},{key:"ends_at",label:"End"},{key:"status",label:"Status"},{key:"required_staff",label:"Required"},{key:"assigned_staff",label:"Assigned"},{key:"shortage",label:"Shortage"}]})},
  {id:"hours",label:"Weekly hours & overtime",note:"Scheduled hours per employee per week; overtime above the tenant threshold.",run:async(_b,l)=>({rows:(await listWeeklyHours()).map(r=>({...r,employee:l.employees.get(r.employee_id)??r.employee_id})),cols:[{key:"employee",label:"Employee"},{key:"week_start",label:"Week"},{key:"scheduled_hours",label:"Hours"},{key:"overtime_hours",label:"Overtime"}]})},
  {id:"patrols",label:"Patrols",note:"Run outcomes. Missed = mandatory checkpoint without a server-verified scan.",run:async(b,l)=>({rows:(await listRuns(1000)).filter(r=>(r.scheduled_for??r.started_at??"")>=b.start&&(r.scheduled_for??r.started_at??"")<b.end).map(r=>({...r,guard:(r.employee_id?l.employees.get(r.employee_id):"")??"",scheduled_for:iso(r.scheduled_for),started_at:iso(r.started_at),completed_at:iso(r.completed_at)})),cols:[{key:"guard",label:"Guard"},{key:"scheduled_for",label:"Scheduled"},{key:"started_at",label:"Started"},{key:"completed_at",label:"Completed"},{key:"status",label:"Status"},{key:"missed_checkpoints",label:"Missed"}]})},
  {id:"incidents",label:"Incidents",note:"Incidents that occurred in the period.",run:async(b,l)=>({rows:(await listIncidents(b)).map(r=>({...r,site:r.site_id?l.sites.get(r.site_id)??"":"",occurred_at:iso(r.occurred_at)})),cols:[{key:"reference_no",label:"Ref"},{key:"title",label:"Title"},{key:"severity",label:"Severity"},{key:"category",label:"Category"},{key:"status",label:"Status"},{key:"site",label:"Site"},{key:"occurred_at",label:"Occurred"}]})},
  {id:"sla",label:"Incident SLA",note:"Response/resolution vs contract targets. Incidents at sites without a contract target are shown as 'no target', never as met.",run:async()=>({rows:(await incidentSla()) as R[],cols:[{key:"reference_no",label:"Ref"},{key:"severity",label:"Severity"},{key:"status",label:"Status"},{key:"response_minutes",label:"Response (min)"},{key:"resolution_hours",label:"Resolution (h)"},{key:"response_sla_state",label:"Response SLA"},{key:"resolution_sla_state",label:"Resolution SLA"}]})},
  {id:"compliance",label:"Compliance status",note:"Current documents with calculated status.",run:async()=>({rows:(await listCompliance()).filter(r=>!r.superseded_by) as unknown as R[],cols:[{key:"subject_name",label:"Subject"},{key:"document_type",label:"Document"},{key:"expiry_date",label:"Expires"},{key:"verification_status",label:"Verification"},{key:"effective_status",label:"Status"}]})},
  {id:"workforce",label:"Workforce",note:"Employee register.",run:async()=>({rows:(await listEmployees()),cols:[{key:"employee_number",label:"No."},{key:"full_name",label:"Name"},{key:"rank",label:"Rank"},{key:"employment_status",label:"Status"},{key:"hire_date",label:"Hired"}]})},
];
const today=()=>new Date().toISOString().slice(0,10);
export default function ReportsPage({profile}:{profile:Profile}){
  void profile;const look=useLookups();const[id,setId]=useState(DEFS[0]!.id);const[range,setRange]=useState({from:new Date(Date.now()-6*864e5).toISOString().slice(0,10),to:today()});
  const[out,setOut]=useState<{rows:R[];cols:{key:string;label:string}[];at:string;label:string;range:string}|null>(null);const[err,setErr]=useState("");const[busy,setBusy]=useState(false);
  const def=DEFS.find(d=>d.id===id)!;
  async function run(){
    setErr("");const bad=validateRange(range);if(bad){setErr(bad);return}if(!look.data){setErr("Reference data is still loading.");return}
    setBusy(true);try{const r=await def.run(rangeBoundsUtc(range,look.data.tz),nameMaps(look.data));setOut({...r,at:new Date().toLocaleString(),label:def.label,range:`${range.from} to ${range.to} (${look.data.tz})`})}catch(e){setErr(errorMessage(e));setOut(null)}finally{setBusy(false)}
  }
  return <div className="space-y-6"><PageHeader eyebrow="Reporting" title="Reports" description="Reports read the same RLS-protected data as the screens. Row counts are shown so truncation is never hidden. PDF = your browser's Print → Save as PDF."/>
    <Section title="Generate"><div className="grid gap-3 p-5 sm:grid-cols-4"><Field label="Report">{i=><Select id={i} value={id} onChange={e=>{setId(e.target.value);setOut(null)}}>{DEFS.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</Select>}</Field>
      <Field label="From">{i=><Input id={i} type="date" value={range.from} onChange={e=>setRange({...range,from:e.target.value})}/>}</Field><Field label="To">{i=><Input id={i} type="date" value={range.to} onChange={e=>setRange({...range,to:e.target.value})}/>}</Field><div className="flex items-end"><Button onClick={()=>void run()} disabled={busy}>{busy?"Running…":"Run report"}</Button></div>
      <p className="text-xs text-slate-500 sm:col-span-4">{def.note} {["hours","sla","compliance","workforce"].includes(id)&&"This report is not filtered by the date range."}</p></div></Section>
    {err&&<Notice kind="error" onClose={()=>setErr("")}>{err}</Notice>}
    {out&&<Section title={out.label} actions={<div className="flex gap-2 print:hidden"><Button onClick={()=>downloadCsv(`${id}-${range.from}-${range.to}.csv`,toCsv(out.rows,out.cols))} disabled={out.rows.length===0}><Download size={16}/>CSV</Button><Button onClick={()=>window.print()}><Printer size={16}/>Print / PDF</Button></div>}>
      <div className="space-y-2 p-5"><p className="text-xs text-slate-500">Period {out.range} · generated {out.at} · <Badge>{out.rows.length} rows</Badge></p>
        {out.rows.length===0?<p className="text-sm text-slate-500">No records for this period. This is a real empty result, not an error.</p>:<DataTable rows={out.rows.slice(0,500)} columns={out.cols} rowKey={out.cols[0]!.key}/>}{out.rows.length>500&&<p className="text-xs text-amber-700">Showing the first 500 of {out.rows.length} rows. The CSV contains all rows.</p>}</div></Section>}</div>;
}
