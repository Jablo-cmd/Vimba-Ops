import {useState} from "react";
import {AlertTriangle,BookOpen,Paperclip,Plus,ShieldCheck} from "lucide-react";
import {Button,Input,Select} from "../components/ui";
import {AsyncBoundary,Badge,DataTable,Field,Form,Modal,Notice,PageHeader,Section,errorMessage,useLoad} from "../components/kit";
import {useLookups} from "../components/lookups";
import {can} from "../lib/roles";
import type {Profile} from "../types";
import {firstError,requiredText} from "../lib/validation";
import {addIncidentEvent,addObEntry,assignIncident,documentUrl,listIncidentEvents,listIncidents,listObEntries,listSites,reportIncident,transitionIncident,uploadDocument,verifyObChain,type Incident} from "../services/operations";

const sev={low:"muted",medium:"info",high:"warn",critical:"bad"} as const;
const stat={open:"warn",under_review:"info",escalated:"bad",resolved:"ok",closed:"muted"} as const;
const NEXT:Record<string,string[]>={open:["under_review","escalated"],under_review:["escalated","resolved"],escalated:["under_review","resolved"],resolved:["closed","under_review"],closed:[]};
const CATS=["theft","trespass","assault","fire","medical","vandalism","alarm","safety_hazard","policy_breach","other"];

export default function IncidentPage({profile}:{profile:Profile}){
  const look=useLookups();const list=useLoad(()=>listIncidents(),[]);const[tab,setTab]=useState<"incidents"|"ob">("incidents");
  const[report,setReport]=useState(false);const[open,setOpen]=useState<Incident|null>(null);const[msg,setMsg]=useState("");
  const[filter,setFilter]=useState({status:"",severity:""});
  const rows=(list.data??[]).filter(i=>(!filter.status||i.status===filter.status)&&(!filter.severity||i.severity===filter.severity));
  const siteName=(id:string|null)=>id?look.data?.sites.get(id)??"—":"—";
  return <div className="space-y-6"><PageHeader eyebrow="Operations" title="Incidents & Occurrence Book" description="Each incident has a reference number and an append-only history. The Occurrence Book is a hash-chained, append-only log: entries cannot be edited, only corrected by a later entry."
    actions={<>{can(profile.role,"reportIncident")&&<Button onClick={()=>setReport(true)}><Plus size={16}/>Report incident</Button>}</>}/>
    {msg&&<Notice kind="success" onClose={()=>setMsg("")}>{msg}</Notice>}
    <div className="flex gap-2">{(["incidents","ob"] as const).map(t=><button key={t} type="button" onClick={()=>setTab(t)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab===t?"bg-slate-900 text-white":"bg-white ring-1 ring-slate-200"}`}>{t==="incidents"?"Incidents":"Occurrence Book"}</button>)}</div>
    {tab==="incidents"?<Section title="Incident register" actions={<div className="flex gap-2"><Select aria-label="Status filter" value={filter.status} onChange={e=>setFilter({...filter,status:e.target.value})}><option value="">All statuses</option>{Object.keys(NEXT).map(s=><option key={s} value={s}>{s.replace("_"," ")}</option>)}</Select><Select aria-label="Severity filter" value={filter.severity} onChange={e=>setFilter({...filter,severity:e.target.value})}><option value="">All severities</option>{Object.keys(sev).map(s=><option key={s}>{s}</option>)}</Select></div>}>
      <AsyncBoundary state={list} isEmpty={()=>rows.length===0} emptyTitle="No incidents" emptyText="Nothing matches. Use Report incident to log one.">{()=><DataTable rows={rows} columns={[
        {key:"reference_no",label:"Ref"},{key:"title",label:"Title"},{key:"severity",label:"Severity",render:r=><Badge kind={sev[r.severity as keyof typeof sev]}>{String(r.severity)}</Badge>},
        {key:"status",label:"Status",render:r=><Badge kind={stat[r.status as keyof typeof stat]}>{String(r.status).replace("_"," ")}</Badge>},{key:"site_id",label:"Site",render:r=>siteName(r.site_id)},
        {key:"occurred_at",label:"Occurred",render:r=>new Date(String(r.occurred_at)).toLocaleString()},{key:"_a",label:"",render:r=><button type="button" className="text-xs font-semibold text-cyan-700" onClick={()=>setOpen(r)}>Open</button>}]}/>}</AsyncBoundary></Section>
      :<ObBook canWrite={can(profile.role,"reportIncident")}/>}
    {report&&<ReportForm onClose={()=>setReport(false)} onDone={async ref=>{setReport(false);setMsg(`Incident ${ref} recorded.`);await list.reload()}}/>}
    {open&&<Detail inc={open} profile={profile} people={look.data?.users??new Map()} onClose={()=>setOpen(null)} onChanged={async()=>{await list.reload()}}/>}</div>;
}

function ReportForm({onClose,onDone}:{onClose:()=>void;onDone:(ref:string)=>Promise<void>}){
  const sites=useLoad(listSites,[]);const[v,setV]=useState({title:"",description:"",severity:"medium" as "low"|"medium"|"high"|"critical",category:"other",site_id:"",occurred_at:new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16)});const[file,setFile]=useState<File|null>(null);
  return <Modal title="Report incident" onClose={onClose}><AsyncBoundary state={sites}>{s=><Form submitLabel="Submit report" onSubmit={async()=>{
    const e=firstError(requiredText(v.title,"Title"),requiredText(v.description,"Description"),v.site_id?null:"Select the site.");if(e)throw new Error(e);
    if(new Date(v.occurred_at).getTime()>Date.now()+60000)throw new Error("Occurrence time cannot be in the future.");
    const r=await reportIncident({title:v.title.trim(),description:v.description.trim(),severity:v.severity,category:v.category,site_id:v.site_id,occurred_at:new Date(v.occurred_at).toISOString()});
    if(file){try{const path=await uploadDocument(file,"incidents");await addIncidentEvent(r.id,"evidence_added","Evidence attached at report time",path)}catch(x){await onDone(r.reference_no);throw new Error(`Incident ${r.reference_no} was saved, but the evidence upload failed: ${errorMessage(x)}`,{cause:x})}}
    await onDone(r.reference_no)}}>
    <Field label="Title *">{id=><Input id={id} value={v.title} onChange={e=>setV({...v,title:e.target.value})}/>}</Field>
    <Field label="What happened *">{id=><textarea id={id} rows={4} className="w-full rounded-xl border border-slate-200 p-2 text-sm" value={v.description} onChange={e=>setV({...v,description:e.target.value})}/>}</Field>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="Severity">{id=><Select id={id} value={v.severity} onChange={e=>setV({...v,severity:e.target.value as typeof v.severity})}>{["low","medium","high","critical"].map(x=><option key={x}>{x}</option>)}</Select>}</Field>
      <Field label="Category">{id=><Select id={id} value={v.category} onChange={e=>setV({...v,category:e.target.value})}>{CATS.map(x=><option key={x} value={x}>{x.replace("_"," ")}</option>)}</Select>}</Field>
      <Field label="Site *">{id=><Select id={id} value={v.site_id} onChange={e=>setV({...v,site_id:e.target.value})}><option value="">Select…</option>{s.map(x=><option key={String(x.id)} value={String(x.id)}>{String(x.name)}</option>)}</Select>}</Field>
      <Field label="Occurred at">{id=><Input id={id} type="datetime-local" value={v.occurred_at} onChange={e=>setV({...v,occurred_at:e.target.value})}/>}</Field></div>
    <Field label="Evidence (photo or PDF, max 10 MB)">{id=><input id={id} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e=>setFile(e.target.files?.[0]??null)}/>}</Field></Form>}</AsyncBoundary></Modal>;
}

function Detail({inc,profile,people,onClose,onChanged}:{inc:Incident;profile:Profile;people:Map<string,string>;onClose:()=>void;onChanged:()=>Promise<void>}){
  const[cur,setCur]=useState(inc);const events=useLoad(()=>listIncidentEvents(inc.id),[cur.status,cur.assigned_to]);
  const[note,setNote]=useState("");const[resolution,setResolution]=useState("");const[err,setErr]=useState("");const[assignee,setAssignee]=useState("");
  const sup=can(profile.role,"reviewIncidents");const mgmt=can(profile.role,"closeIncidents");
  const reload=async()=>{const fresh=(await listIncidents()).find(i=>i.id===inc.id);if(fresh)setCur(fresh);await onChanged();await events.reload()};
  const run=async(f:()=>Promise<unknown>)=>{setErr("");try{await f();await reload()}catch(e){setErr(errorMessage(e))}};
  const options=(NEXT[cur.status]??[]).filter(s=>s!=="closed"&&!(cur.status==="resolved"&&s==="under_review")||mgmt);
  return <Modal title={`${cur.reference_no??"Incident"} — ${cur.title}`} onClose={onClose}>{err&&<Notice kind="error" onClose={()=>setErr("")}>{err}</Notice>}
    <div className="mb-3 flex flex-wrap gap-2"><Badge kind={sev[cur.severity as keyof typeof sev]}>{cur.severity}</Badge><Badge kind={stat[cur.status as keyof typeof stat]}>{cur.status.replace("_"," ")}</Badge><Badge>{cur.category}</Badge>{cur.assigned_to&&<Badge kind="info">Assigned: {people.get(cur.assigned_to)??"user"}</Badge>}</div>
    <p className="whitespace-pre-wrap text-sm text-slate-700">{cur.description}</p>{cur.resolution&&<p className="mt-2 rounded-lg bg-emerald-50 p-2 text-sm"><b>Resolution:</b> {cur.resolution}</p>}
    {cur.evidence_paths.length>0&&<div className="mt-2 flex flex-wrap gap-2">{cur.evidence_paths.map(p=><button key={p} type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-700" onClick={()=>void documentUrl(p).then(u=>window.open(u,"_blank","noopener")).catch(e=>setErr(errorMessage(e)))}><Paperclip size={12}/>Evidence</button>)}</div>}
    {sup&&cur.status!=="closed"&&<div className="mt-4 space-y-3 rounded-xl border border-slate-200 p-3">
      <Field label="Note / corrective action">{id=><Input id={id} value={note} onChange={e=>setNote(e.target.value)}/>}</Field>
      <div className="flex flex-wrap gap-2"><Button disabled={note.trim().length<3} onClick={()=>void run(async()=>{await addIncidentEvent(cur.id,"investigation_note",note.trim());setNote("")})}>Add investigation note</Button><Button disabled={note.trim().length<3} onClick={()=>void run(async()=>{await addIncidentEvent(cur.id,"corrective_action",note.trim());setNote("")})}>Add corrective action</Button></div>
      <div className="flex gap-2"><Select aria-label="Assign to" value={assignee} onChange={e=>setAssignee(e.target.value)}><option value="">Assign to…</option>{[...people].map(([id,n])=><option key={id} value={id}>{n}</option>)}</Select><Button disabled={!assignee} onClick={()=>void run(()=>assignIncident(cur.id,assignee))}>Assign</Button></div>
      {(cur.status==="under_review"||cur.status==="escalated")&&<Field label="Resolution summary (required to resolve)">{id=><Input id={id} value={resolution} onChange={e=>setResolution(e.target.value)}/>}</Field>}
      <div className="flex flex-wrap gap-2">{options.map(s=><Button key={s} className={s==="escalated"?"!bg-red-600":""} onClick={()=>void run(()=>transitionIncident(cur.id,s,note.trim()||undefined,resolution.trim()||undefined))}>{s==="escalated"&&<AlertTriangle size={16}/>}{s==="closed"&&<ShieldCheck size={16}/>}Move to {s.replace("_"," ")}</Button>)}</div>
      {cur.status==="resolved"&&!mgmt&&<p className="text-xs text-slate-500">Closing or reopening a resolved incident needs management approval.</p>}</div>}
    <h4 className="mt-4 text-sm font-bold">History (append-only)</h4><AsyncBoundary state={events} isEmpty={d=>d.length===0} emptyTitle="No events">{d=><ul className="mt-2 space-y-1 text-sm">{d.map(e=><li key={e.id} className="border-l-2 border-slate-200 pl-3"><span className="text-xs text-slate-400">{new Date(e.created_at).toLocaleString()}</span> <b>{e.event_type.replaceAll("_"," ")}</b>{e.to_status&&<> → {e.to_status.replace("_"," ")}</>}{e.note&&<p className="text-slate-600">{e.note}</p>}</li>)}</ul>}</AsyncBoundary></Modal>;
}

function ObBook({canWrite}:{canWrite:boolean}){
  const sites=useLoad(listSites,[]);const[site,setSite]=useState("");const entries=useLoad(()=>site?listObEntries(site):Promise.resolve([]),[site]);
  const[body,setBody]=useState("");const[cat,setCat]=useState("general");const[res,setRes]=useState<{k:"success"|"error";t:string}|null>(null);
  return <Section title="Occurrence Book"><div className="space-y-3 p-5"><Field label="Site">{id=><Select id={id} value={site} onChange={e=>setSite(e.target.value)}><option value="">Select a site…</option>{(sites.data??[]).map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</Select>}</Field>
    {res&&<Notice kind={res.k} onClose={()=>setRes(null)}>{res.t}</Notice>}
    {site&&<><div className="flex gap-2"><Button onClick={()=>void verifyObChain(site).then(n=>setRes({k:"success",t:`Chain intact: ${String(n)} entries verified.`})).catch(e=>setRes({k:"error",t:errorMessage(e)}))}><BookOpen size={16}/>Verify integrity</Button></div>
      {canWrite&&<Form submitLabel="Add entry" onSubmit={async()=>{if(body.trim().length<3)throw new Error("Entry text is required.");await addObEntry(site,body.trim(),cat);setBody("");await entries.reload()}}>
        <div className="grid gap-2 sm:grid-cols-[10rem_1fr]"><Select aria-label="Category" value={cat} onChange={e=>setCat(e.target.value)}>{["general","shift_handover","visitor","alarm","incident","maintenance"].map(c=><option key={c}>{c}</option>)}</Select><Input aria-label="Entry" placeholder="Entries cannot be edited once saved" value={body} onChange={e=>setBody(e.target.value)}/></div></Form>}
      <AsyncBoundary state={entries} isEmpty={d=>d.length===0} emptyTitle="No entries yet">{d=><DataTable rows={d} columns={[{key:"entry_no",label:"#"},{key:"occurred_at",label:"Time",render:r=>new Date(String(r.occurred_at)).toLocaleString()},{key:"category",label:"Category"},{key:"body",label:"Entry"}]}/>}</AsyncBoundary></>}</div></Section>;
}
