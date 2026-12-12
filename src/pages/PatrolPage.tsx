import {useEffect,useMemo,useRef,useState} from "react";
import {Camera,MapPin,Play,Plus,QrCode,Wifi,WifiOff} from "lucide-react";
import {Button,Card,Input,Select} from "../components/ui";
import {AsyncBoundary,Badge,DataTable,Field,Form,Modal,Notice,PageHeader,Section,errorMessage,useLoad} from "../components/kit";
import {useLookups} from "../components/lookups";
import {can} from "../lib/roles";
import type {Profile} from "../types";
import QrScanner,{qrCameraSupported} from "../components/QrScanner";
import {ScanQueue,type StorageLike} from "../lib/offlineQueue";
import {firstError,optionalCoordinate,requiredText} from "../lib/validation";
import {assignPatrol,buildScan,completePatrol,getPosition,listCheckpointStates,listCheckpoints,listEmployees,listRoutes,listRuns,listSites,reviewPatrol,saveCheckpoint,saveRoute,sendScan,setCheckpointQr,startPatrol,uploadDocument,type PatrolRun} from "../services/operations";

const kind={completed:"ok",completed_with_exceptions:"warn",in_progress:"info",scheduled:"muted",abandoned:"bad",cancelled:"muted"} as const;
const stateKind={verified:"ok",missed:"bad",unverified_attempt:"warn",pending:"muted"} as const;
function storage():StorageLike{try{localStorage.setItem("__t","1");localStorage.removeItem("__t");return localStorage}catch{const m=new Map<string,string>();return{getItem:k=>m.get(k)??null,setItem:(k,v)=>void m.set(k,v)}}}

export default function PatrolPage({profile}:{profile:Profile}){
  const manage=can(profile.role,"managePatrols");const guard=!!profile.employee_id;const look=useLookups();
  const runs=useLoad(()=>listRuns(),[]);const states=useLoad(async()=>listCheckpointStates((runs.data??[]).map(r=>r.id)),[runs.data]);
  const[open,setOpen]=useState<PatrolRun|null>(null);const[msg,setMsg]=useState<{k:"success"|"error";t:string}|null>(null);
  const[panel,setPanel]=useState<null|"route"|"assign"|"checkpoints">(null);
  const mine=(runs.data??[]).filter(r=>r.employee_id===profile.employee_id&&["scheduled","in_progress"].includes(r.status));
  const rname=useLoad(async()=>new Map((await listRoutes()).map(r=>[r.id,r.name])),[]);
  const verifiedFor=(id:string)=>(states.data??[]).filter(s=>s.run_id===id&&s.state==="verified").length;
  const totalFor=(id:string)=>(states.data??[]).filter(s=>s.run_id===id).length;
  return <div className="space-y-6"><PageHeader eyebrow="Field assurance" title="Patrols & guard tours" description="A checkpoint counts as verified only when the server confirms a QR token match, or a device GPS fix inside the checkpoint radius. Manual entries are never treated as verified. GPS is device-reported."
    actions={manage&&<><Button onClick={()=>setPanel("route")} className="bg-white !text-slate-800 ring-1 ring-slate-200"><Plus size={16}/>Route</Button><Button onClick={()=>setPanel("checkpoints")} className="bg-white !text-slate-800 ring-1 ring-slate-200"><MapPin size={16}/>Checkpoints</Button><Button onClick={()=>setPanel("assign")}><Plus size={16}/>Assign patrol</Button></>}/>
    {msg&&<Notice kind={msg.k} onClose={()=>setMsg(null)}>{msg.t}</Notice>}
    {guard&&<GuardPanel runs={mine} routeName={id=>rname.data?.get(id)??"Route"} onChanged={async m=>{setMsg({k:"success",t:m});await runs.reload()}}/>}
    <Section title="Patrol history"><AsyncBoundary state={runs} isEmpty={d=>d.length===0} emptyTitle="No patrols yet" emptyText={manage?"Create a route with checkpoints, then assign a patrol.":"No patrols are assigned to you."}>{d=><DataTable rows={d} columns={[
      {key:"route_id",label:"Route",render:r=>rname.data?.get(String(r.route_id))??"—"},{key:"employee_id",label:"Guard",render:r=>look.data?.employees.get(String(r.employee_id))??"—"},
      {key:"status",label:"Status",render:r=><Badge kind={kind[r.status as keyof typeof kind]}>{String(r.status).replaceAll("_"," ")}</Badge>},{key:"started_at",label:"Started",render:r=>r.started_at?new Date(String(r.started_at)).toLocaleString():"—"},
      {key:"cp",label:"Verified",render:r=>`${verifiedFor(String(r.id))}/${totalFor(String(r.id))}`},{key:"missed_checkpoints",label:"Missed"},{key:"reviewed_at",label:"Reviewed",render:r=>r.reviewed_at?"Yes":"—"},
      {key:"_a",label:"",render:r=><button type="button" className="text-xs font-semibold text-cyan-700" onClick={()=>setOpen(r)}>Inspect</button>}]}/>}</AsyncBoundary></Section>
    {open&&<Inspect run={open} manage={manage} states={(states.data??[]).filter(s=>s.run_id===open.id)} onClose={()=>setOpen(null)} onReviewed={async()=>{setOpen(null);setMsg({k:"success",t:"Review recorded."});await runs.reload()}}/>}
    {panel==="route"&&<RouteForm onClose={()=>setPanel(null)} onDone={async()=>{setPanel(null);setMsg({k:"success",t:"Route saved."});await rname.reload()}}/>}
    {panel==="checkpoints"&&<CheckpointManager onClose={()=>setPanel(null)}/>}
    {panel==="assign"&&<AssignPatrol onClose={()=>setPanel(null)} onDone={async()=>{setPanel(null);setMsg({k:"success",t:"Patrol assigned and the guard notified."});await runs.reload()}}/>}</div>;
}

function Inspect({run,manage,states,onClose,onReviewed}:{run:PatrolRun;manage:boolean;states:Awaited<ReturnType<typeof listCheckpointStates>>;onClose:()=>void;onReviewed:()=>Promise<void>}){
  const[notes,setNotes]=useState(run.review_notes??"");const closed=["completed","completed_with_exceptions"].includes(run.status);
  return <Modal title="Patrol evidence" onClose={onClose}><p className="mb-3 text-sm text-slate-500">Missed checkpoints are mandatory checkpoints with no server-verified scan. Times are server receipt times.</p>
    <DataTable rows={states} rowKey="checkpoint_id" columns={[{key:"sequence_no",label:"#"},{key:"checkpoint_name",label:"Checkpoint"},{key:"state",label:"State",render:r=><Badge kind={stateKind[r.state]}>{String(r.state).replaceAll("_"," ")}</Badge>},{key:"late",label:"Late",render:r=>r.late?<Badge kind="warn">late</Badge>:"—"},{key:"mandatory",label:"Mandatory",render:r=>r.mandatory?"Yes":"No"}]}/>
    {manage&&closed&&<div className="mt-4"><Form submitLabel={run.reviewed_at?"Update review":"Record review"} onSubmit={async()=>{await reviewPatrol(run.id,notes.trim());await onReviewed()}}><Field label="Supervisor review notes">{id=><Input id={id} value={notes} onChange={e=>setNotes(e.target.value)}/>}</Field></Form></div>}</Modal>;
}

function GuardPanel({runs,routeName,onChanged}:{runs:PatrolRun[];routeName:(id:string)=>string;onChanged:(m:string)=>Promise<void>}){
  const queue=useMemo(()=>new ScanQueue(storage()),[]);const[tick,setTick]=useState(0);const bump=()=>setTick(t=>t+1);
  const[online,setOnline]=useState(navigator.onLine);const[busy,setBusy]=useState(false);const[err,setErr]=useState("");const syncing=useRef(false);
  const[active,setActive]=useState<PatrolRun|null>(null);
  const cps=useLoad(()=>active?listCheckpoints(active.route_id):Promise.resolve([]),[active?.route_id]);
  const flush=async()=>{if(syncing.current)return;syncing.current=true;try{await queue.flush(sendScan)}finally{syncing.current=false;bump()}};
  useEffect(()=>{const on=()=>{setOnline(true);void flush()},off=()=>setOnline(false);window.addEventListener("online",on);window.addEventListener("offline",off);void flush();return()=>{window.removeEventListener("online",on);window.removeEventListener("offline",off)}},[]);
  void tick;const pending=queue.pending(),rejected=queue.rejected();
  async function scan(cpId:string,method:"gps"|"qr",token?:string,file?:File|null){
    setBusy(true);setErr("");
    try{
      const pos=method==="gps"?await getPosition():null;
      if(method==="gps"&&!pos)throw new Error("Location is unavailable. Enable location access, or use the QR code if this checkpoint has one.");
      const e=buildScan(active!.id,cpId,method,pos,token);
      if(file&&navigator.onLine)e.evidencePath=await uploadDocument(file,"patrols");
      queue.enqueue(e);bump();await flush();
    }catch(x){setErr(errorMessage(x))}finally{setBusy(false)}
  }
  async function start(r:PatrolRun){setBusy(true);setErr("");try{await startPatrol(r.id);setActive({...r,status:"in_progress"});await onChanged("Patrol started.")}catch(e){setErr(errorMessage(e))}finally{setBusy(false)}}
  async function finish(){
    if(!active)return;setBusy(true);setErr("");
    try{await flush();if(queue.pending().length)throw new Error("Some scans have not synced yet. Reconnect and try again — nothing has been lost.");
      const r=await completePatrol(active.id);setActive(null);await onChanged(r.missed_checkpoints?`Patrol completed with ${r.missed_checkpoints} missed checkpoint(s).`:"Patrol completed. All mandatory checkpoints verified.")}catch(e){setErr(errorMessage(e))}finally{setBusy(false)}
  }
  return <Section title="My patrols" actions={<Badge kind={online?"ok":"warn"}>{online?<><Wifi className="mr-1 inline" size={12}/>Online</>:<><WifiOff className="mr-1 inline" size={12}/>Offline – scans queue locally</>}</Badge>}>
    <div className="space-y-3 p-5">{err&&<Notice kind="error" onClose={()=>setErr("")}>{err}</Notice>}
      {pending.length>0&&<Notice kind="error">{pending.length} scan(s) waiting to sync. <button type="button" className="font-semibold underline" onClick={()=>void flush()}>Retry now</button></Notice>}
      {rejected.map(r=><Notice key={r.event.clientEventId} kind="error" onClose={()=>{queue.dismissRejected(r.event.clientEventId);bump()}}>A scan was rejected by the server: {r.lastError}</Notice>)}
      {!active&&runs.length===0&&<p className="text-sm text-slate-500">No patrols assigned to you.</p>}
      {!active&&runs.map(r=><div key={r.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3"><div><p className="font-semibold">{routeName(r.route_id)}</p><p className="text-xs text-slate-500">{r.scheduled_for?new Date(r.scheduled_for).toLocaleString():"Unscheduled"} · {r.status.replaceAll("_"," ")}</p></div>
        {r.status==="scheduled"?<Button onClick={()=>void start(r)} disabled={busy||!online}><Play size={16}/>Start</Button>:<Button onClick={()=>setActive(r)}>Resume</Button>}</div>)}
      {active&&<><AsyncBoundary state={cps} isEmpty={d=>d.length===0}>{d=><ul className="space-y-2">{d.filter(c=>c.status==="active").map(c=><CheckpointRow key={c.id} cp={c} busy={busy} onScan={scan}/>)}</ul>}</AsyncBoundary><div className="flex justify-end gap-2"><Button onClick={()=>setActive(null)} className="bg-white !text-slate-800 ring-1 ring-slate-200">Back</Button><Button onClick={()=>void finish()} disabled={busy||!online}>Complete patrol</Button></div></>}</div></Section>;
}
function CheckpointRow({cp,busy,onScan}:{cp:Awaited<ReturnType<typeof listCheckpoints>>[number];busy:boolean;onScan:(id:string,m:"gps"|"qr",token?:string,file?:File|null)=>Promise<void>}){
  const[token,setToken]=useState("");const[file,setFile]=useState<File|null>(null);const[cam,setCam]=useState(false);
  return <li className="rounded-xl border border-slate-200 p-3"><div className="flex items-center justify-between gap-2"><p className="font-semibold">{cp.sequence_no}. {cp.name} <Badge>{cp.verification_type.toUpperCase()}</Badge></p></div>
    <div className="mt-2 flex flex-wrap items-center gap-2">{cp.verification_type==="gps"?<Button disabled={busy} onClick={()=>void onScan(cp.id,"gps",undefined,file)}><MapPin size={16}/>Record at checkpoint</Button>
      :<><Input aria-label="QR token" className="max-w-xs" placeholder="Scan or enter QR code" value={token} onChange={e=>setToken(e.target.value)}/><Button disabled={busy||token.length<16} onClick={()=>void onScan(cp.id,"qr",token,file)}><QrCode size={16}/>Verify</Button>{qrCameraSupported()&&<Button disabled={busy} className="bg-white !text-slate-800 ring-1 ring-slate-200" onClick={()=>setCam(true)}><Camera size={16}/>Scan</Button>}</>}
      <label className="inline-flex cursor-pointer items-center gap-1 text-xs text-slate-500"><Camera size={14}/>Photo<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={e=>setFile(e.target.files?.[0]??null)}/>{file&&<span className="ml-1 text-emerald-700">attached</span>}</label></div>
    {cam&&<QrScanner onClose={()=>setCam(false)} onCode={c=>{setCam(false);setToken(c);void onScan(cp.id,"qr",c,file)}}/>}{cp.verification_type==="qr"&&!qrCameraSupported()&&<p className="mt-1 text-xs text-slate-400">This browser cannot scan QR codes; type or paste the code printed at the checkpoint.</p>}</li>;
}

function RouteForm({onClose,onDone}:{onClose:()=>void;onDone:()=>Promise<void>}){
  const sites=useLoad(listSites,[]);const[v,setV]=useState({name:"",site_id:"",description:""});
  return <Modal title="Patrol route" onClose={onClose}><AsyncBoundary state={sites}>{s=><Form submitLabel="Save route" onSubmit={async()=>{const e=firstError(requiredText(v.name,"Route name"),v.site_id?null:"Select a site.");if(e)throw new Error(e);await saveRoute({name:v.name.trim(),site_id:v.site_id,description:v.description.trim()||null});await onDone()}}>
    <Field label="Name *">{id=><Input id={id} value={v.name} onChange={e=>setV({...v,name:e.target.value})}/>}</Field><Field label="Site *">{id=><Select id={id} value={v.site_id} onChange={e=>setV({...v,site_id:e.target.value})}><option value="">Select…</option>{s.map(x=><option key={String(x.id)} value={String(x.id)}>{String(x.name)}</option>)}</Select>}</Field>
    <Field label="Description">{id=><Input id={id} value={v.description} onChange={e=>setV({...v,description:e.target.value})}/>}</Field></Form>}</AsyncBoundary></Modal>;
}
function CheckpointManager({onClose}:{onClose:()=>void}){
  const routes=useLoad(listRoutes,[]);const[route,setRoute]=useState("");const cps=useLoad(()=>route?listCheckpoints(route):Promise.resolve([]),[route]);
  const[v,setV]=useState({name:"",sequence_no:"1",latitude:"",longitude:"",radius_m:"50",offset:"",mandatory:true});const[qr,setQr]=useState<{id:string;token:string}|null>(null);const[msg,setMsg]=useState("");
  return <Modal title="Checkpoints" onClose={onClose}><Field label="Route">{id=><Select id={id} value={route} onChange={e=>setRoute(e.target.value)}><option value="">Select…</option>{(routes.data??[]).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</Select>}</Field>
    {route&&<><AsyncBoundary state={cps} isEmpty={d=>d.length===0} emptyTitle="No checkpoints">{d=><ul className="my-3 space-y-1 text-sm">{d.map(c=><li key={c.id} className="flex items-center justify-between"><span>{c.sequence_no}. {c.name} <Badge>{c.verification_type}</Badge></span><button type="button" className="text-xs font-semibold text-cyan-700" onClick={()=>setQr({id:c.id,token:crypto.randomUUID().replaceAll("-","")})}>Set QR code</button></li>)}</ul>}</AsyncBoundary>
      {qr&&<div className="mb-3 rounded-xl bg-amber-50 p-3 text-sm"><p>Print this code at the checkpoint. It is shown once; only its hash is stored.</p><code className="mt-1 block break-all font-mono text-xs">{qr.token}</code><Button className="mt-2" onClick={()=>void setCheckpointQr(qr.id,qr.token).then(()=>{setQr(null);setMsg("QR code activated.");return cps.reload()}).catch(e=>setMsg(errorMessage(e)))}>Activate this code</Button></div>}
      {msg&&<Notice kind="success" onClose={()=>setMsg("")}>{msg}</Notice>}
      <Form submitLabel="Add GPS checkpoint" onSubmit={async()=>{const e=firstError(requiredText(v.name,"Name"),requiredText(v.latitude,"Latitude"),requiredText(v.longitude,"Longitude"),optionalCoordinate(v.latitude,"lat"),optionalCoordinate(v.longitude,"lng"));if(e)throw new Error(e);
        await saveCheckpoint({route_id:route,name:v.name.trim(),sequence_no:+v.sequence_no,latitude:+v.latitude,longitude:+v.longitude,radius_m:+v.radius_m,expected_offset_minutes:v.offset?+v.offset:null,mandatory:v.mandatory});setV({...v,name:"",sequence_no:String(+v.sequence_no+1)});await cps.reload()}}>
        <div className="grid gap-2 sm:grid-cols-2"><Field label="Name *">{id=><Input id={id} value={v.name} onChange={e=>setV({...v,name:e.target.value})}/>}</Field><Field label="Sequence">{id=><Input id={id} type="number" min={1} value={v.sequence_no} onChange={e=>setV({...v,sequence_no:e.target.value})}/>}</Field>
          <Field label="Latitude *">{id=><Input id={id} value={v.latitude} onChange={e=>setV({...v,latitude:e.target.value})}/>}</Field><Field label="Longitude *">{id=><Input id={id} value={v.longitude} onChange={e=>setV({...v,longitude:e.target.value})}/>}</Field>
          <Field label="Radius (m)">{id=><Input id={id} type="number" value={v.radius_m} onChange={e=>setV({...v,radius_m:e.target.value})}/>}</Field><Field label="Expected minutes after start" hint="Optional; enables late detection.">{id=><Input id={id} type="number" value={v.offset} onChange={e=>setV({...v,offset:e.target.value})}/>}</Field></div></Form></>}</Modal>;
}
function AssignPatrol({onClose,onDone}:{onClose:()=>void;onDone:()=>Promise<void>}){
  const o=useLoad(async()=>({routes:await listRoutes(),emps:(await listEmployees()).filter(e=>e.employment_status==="active")}),[]);const[v,setV]=useState({route:"",emp:"",when:"",due:""});
  return <Modal title="Assign patrol" onClose={onClose}><AsyncBoundary state={o}>{d=><Form submitLabel="Assign" onSubmit={async()=>{if(!v.route||!v.emp||!v.when)throw new Error("Route, guard and start time are required.");await assignPatrol(v.route,v.emp,new Date(v.when).toISOString(),v.due?new Date(v.due).toISOString():null);await onDone()}}>
    <Field label="Route *">{id=><Select id={id} value={v.route} onChange={e=>setV({...v,route:e.target.value})}><option value="">Select…</option>{d.routes.filter(r=>r.status==="active").map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</Select>}</Field>
    <Field label="Guard *">{id=><Select id={id} value={v.emp} onChange={e=>setV({...v,emp:e.target.value})}><option value="">Select…</option>{d.emps.map(e=><option key={String(e.id)} value={String(e.id)}>{String(e.employee_number)} {String(e.full_name)}</option>)}</Select>}</Field>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="Scheduled for *">{id=><Input id={id} type="datetime-local" value={v.when} onChange={e=>setV({...v,when:e.target.value})}/>}</Field><Field label="Due by">{id=><Input id={id} type="datetime-local" value={v.due} onChange={e=>setV({...v,due:e.target.value})}/>}</Field></div></Form>}</AsyncBoundary></Modal>;
}
void Card;
