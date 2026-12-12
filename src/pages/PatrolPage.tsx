import {useCallback,useEffect,useMemo,useState} from "react";
import {Play,CheckCircle2,ScanLine} from "lucide-react";
import ResourceManager from "../components/ResourceManager";
import {Button,Card,Empty,Input,Spinner} from "../components/ui";
import ErrorState from "../components/ErrorState";
import {lookupOptions,type LookupOption,type Row} from "../services/crud";
import {completePatrol,listPatrolRuns,startPatrol} from "../services/workflows";
import {listCheckpoints,listScanEvents,matchCheckpoint,patrolProgress,scanCheckpoint,type Checkpoint} from "../services/patrols";
import {formatDateTime} from "../lib/date";
import {resourceConfigs} from "./resources";
import type {Profile} from "../types";

export default function PatrolPage({profile}:{profile:Profile}){
  const[runs,setRuns]=useState<Row[]>([]);const[routes,setRoutes]=useState<LookupOption[]>([]);const[people,setPeople]=useState<LookupOption[]>([]);
  const[checkpoints,setCheckpoints]=useState<Checkpoint[]>([]);const[events,setEvents]=useState<Row[]>([]);
  const[error,setError]=useState("");const[notice,setNotice]=useState("");const[loading,setLoading]=useState(true);const[tick,setTick]=useState(0);
  const[scanRun,setScanRun]=useState<string|null>(null);const[code,setCode]=useState("");
  const canManage=(resourceConfigs.patrol_routes.writeRoles as readonly string[]).includes(profile.role);
  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{
      const r=await listPatrolRuns();
      const[rt,p,cps,ev]=await Promise.all([lookupOptions("patrol_routes","name"),lookupOptions("employees","full_name").catch(()=>[] as LookupOption[]),listCheckpoints().catch(()=>[] as Checkpoint[]),listScanEvents(r.map(x=>String(x.id))).catch(()=>[] as Row[])]);
      setRuns(r);setRoutes(rt);setPeople(p);setCheckpoints(cps);setEvents(ev);
    }catch{setError("Unable to load patrol runs.")}finally{setLoading(false)}
  },[]);
  useEffect(()=>{void load()},[load,tick]);
  async function act(fn:()=>Promise<void>,fail="Unable to update the patrol. Is your account linked to an employee record?"){setError("");setNotice("");try{await fn();setTick(t=>t+1)}catch(e){setError(e instanceof Error&&e.message!==""&&!e.message.startsWith("Unable to load")&&fail===""?e.message:fail)}}
  const name=(l:LookupOption[],v:unknown)=>l.find(o=>o.value===v)?.label??"—";
  const progressFor=useMemo(()=>(run:Row)=>{
    const cps=checkpoints.filter(c=>c.route_id===run.route_id);
    const scanned=new Set(events.filter(e=>e.run_id===run.id).map(e=>String(e.checkpoint_id)));
    return patrolProgress(cps,scanned);
  },[checkpoints,events]);

  async function scan(run:Row){
    setError("");setNotice("");
    const cps=checkpoints.filter(c=>c.route_id===run.route_id);
    const cp=matchCheckpoint(code,cps);
    if(!cp){setError("That code does not match any checkpoint on this route.");return}
    try{const r=await scanCheckpoint(String(run.id),cp);setNotice(`${cp.name} recorded${r.located?" with location":""}.`);setCode("");setTick(t=>t+1)}
    catch(e){setError(e instanceof Error?e.message:"Unable to record the scan.")}
  }
  async function finish(run:Row){
    const p=progressFor(run);
    if(p.total>0&&!p.complete&&!window.confirm(`${p.missed.length} checkpoint(s) not scanned (${p.missed.map(m=>m.name).join(", ")}). Complete the patrol anyway?`))return;
    await act(()=>completePatrol(String(run.id)));
  }
  const routeCfg={...resourceConfigs.patrol_routes,extraActions:(r:Row)=><button type="button" aria-label="Start patrol" onClick={()=>void act(()=>startPatrol(String(r.id)))} className="grid size-8 place-items-center rounded-lg border text-cyan-700"><Play size={14}/></button>};
  return <div className="space-y-8">
    <ResourceManager config={routeCfg} role={profile.role}/>
    {canManage&&<ResourceManager config={resourceConfigs.patrol_checkpoints} role={profile.role}/>}
    <Card><div className="border-b border-slate-100 p-5"><h3 className="font-bold">Patrol runs</h3><p className="text-xs text-slate-500">Start a run from a route, scan each checkpoint code, then complete the patrol.</p></div>
      {notice&&<p role="status" className="mx-5 mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
      {error?<ErrorState message={error} onRetry={()=>setTick(t=>t+1)}/>:loading?<div className="grid min-h-32 place-items-center"><Spinner/></div>:runs.length===0?<Empty title="No patrol runs" description="Start a patrol from a route to record it here."/>:
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase"><tr>{["route","guard","started","completed","checkpoints","status",""].map(x=><th key={x} className="px-5 py-3">{x}</th>)}</tr></thead>
        <tbody className="divide-y">{runs.map(r=>{const p=progressFor(r);const active=r.status==="in_progress";return <tr key={String(r.id)}><td className="px-5 py-4 font-medium">{name(routes,r.route_id)}</td><td className="px-5 py-4">{name(people,r.employee_id)}</td><td className="px-5 py-4">{formatDateTime(r.started_at)}</td><td className="px-5 py-4">{formatDateTime(r.completed_at)}</td>
          <td className="px-5 py-4">{p.total?`${p.done}/${p.total}`:"—"}</td><td className="px-5 py-4">{String(r.status).replace(/_/g," ")}</td>
          <td className="px-5 py-4">{active&&<div className="flex items-center justify-end gap-1">
            {scanRun===r.id?<><Input aria-label="Checkpoint code" autoFocus value={code} onChange={e=>setCode(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void scan(r)}}} placeholder="Scan or type code" className="!w-40 !py-1.5"/><Button onClick={()=>void scan(r)} disabled={!code.trim()}>Record</Button></>
              :<button type="button" aria-label="Scan checkpoint" onClick={()=>{setScanRun(String(r.id));setCode("")}} className="grid size-8 place-items-center rounded-lg border text-cyan-700"><ScanLine size={14}/></button>}
            <button type="button" aria-label="Complete patrol" onClick={()=>void finish(r)} className="grid size-8 place-items-center rounded-lg border text-emerald-600"><CheckCircle2 size={14}/></button></div>}</td></tr>})}</tbody></table></div>}
    </Card>
  </div>;
}
