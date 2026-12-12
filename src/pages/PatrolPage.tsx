import {useCallback,useEffect,useState} from "react";
import {Play,CheckCircle2} from "lucide-react";
import ResourceManager from "../components/ResourceManager";
import {Card,Empty,Spinner} from "../components/ui";
import ErrorState from "../components/ErrorState";
import {lookupOptions,type LookupOption,type Row} from "../services/crud";
import {completePatrol,listPatrolRuns,startPatrol} from "../services/workflows";
import {formatDateTime} from "../lib/date";
import {resourceConfigs} from "./resources";
import type {Profile} from "../types";

export default function PatrolPage({profile}:{profile:Profile}){
  const[runs,setRuns]=useState<Row[]>([]);const[routes,setRoutes]=useState<LookupOption[]>([]);const[people,setPeople]=useState<LookupOption[]>([]);
  const[error,setError]=useState("");const[loading,setLoading]=useState(true);const[tick,setTick]=useState(0);
  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{const[r,rt,p]=await Promise.all([listPatrolRuns(),lookupOptions("patrol_routes","name"),lookupOptions("employees","full_name").catch(()=>[] as LookupOption[])]);setRuns(r);setRoutes(rt);setPeople(p)}
    catch{setError("Unable to load patrol runs.")}finally{setLoading(false)}
  },[]);
  useEffect(()=>{void load()},[load,tick]);
  async function act(fn:()=>Promise<void>){setError("");try{await fn();setTick(t=>t+1)}catch{setError("Unable to update the patrol. Is your account linked to an employee record?")}}
  const name=(l:LookupOption[],v:unknown)=>l.find(o=>o.value===v)?.label??"—";
  const cfg={...resourceConfigs.patrol_routes,extraActions:(r:Row)=><button type="button" aria-label="Start patrol" onClick={()=>void act(()=>startPatrol(String(r.id)))} className="grid size-8 place-items-center rounded-lg border text-cyan-700"><Play size={14}/></button>};
  return <div className="space-y-8">
    <ResourceManager config={cfg} role={profile.role}/>
    <Card><div className="border-b border-slate-100 p-5"><h3 className="font-bold">Patrol runs</h3><p className="text-xs text-slate-500">Start a run from a route above; complete it when the tour is finished.</p></div>
      {error?<ErrorState message={error} onRetry={()=>setTick(t=>t+1)}/>:loading?<div className="grid min-h-32 place-items-center"><Spinner/></div>:runs.length===0?<Empty title="No patrol runs" description="Start a patrol from a route to record it here."/>:
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase"><tr>{["route","guard","started","completed","status",""].map(x=><th key={x} className="px-5 py-3">{x}</th>)}</tr></thead>
        <tbody className="divide-y">{runs.map(r=><tr key={String(r.id)}><td className="px-5 py-4 font-medium">{name(routes,r.route_id)}</td><td className="px-5 py-4">{name(people,r.employee_id)}</td><td className="px-5 py-4">{formatDateTime(r.started_at)}</td><td className="px-5 py-4">{formatDateTime(r.completed_at)}</td><td className="px-5 py-4">{String(r.status)}</td>
          <td className="px-5 py-4">{r.status==="in_progress"&&<button type="button" aria-label="Complete patrol" onClick={()=>void act(()=>completePatrol(String(r.id)))} className="grid size-8 place-items-center rounded-lg border text-emerald-600"><CheckCircle2 size={14}/></button>}</td></tr>)}</tbody></table></div>}
    </Card>
  </div>;
}
