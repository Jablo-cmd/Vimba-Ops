import {useCallback,useEffect,useState} from "react";
import {Users,X} from "lucide-react";
import ResourceManager from "../components/ResourceManager";
import {Button,Card,Select,Spinner} from "../components/ui";
import ErrorState from "../components/ErrorState";
import {lookupOptions,type LookupOption,type Row} from "../services/crud";
import {assignEmployee,listAssignments,removeAssignment} from "../services/workflows";
import {resourceConfigs} from "./resources";
import type {Profile} from "../types";

function AssignPanel({shiftId,canEdit,onClose}:{shiftId:string;canEdit:boolean;onClose:()=>void}){
  const[assigned,setAssigned]=useState<Row[]>([]);
  const[people,setPeople]=useState<LookupOption[]>([]);
  const[pick,setPick]=useState("");
  const[error,setError]=useState("");
  const[loading,setLoading]=useState(true);
  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{const[a,p]=await Promise.all([listAssignments(shiftId),lookupOptions("employees","full_name")]);setAssigned(a);setPeople(p)}
    catch{setError("Unable to load assignments.")}finally{setLoading(false)}
  },[shiftId]);
  useEffect(()=>{void load()},[load]);
  async function add(){
    if(!pick)return;setError("");
    try{await assignEmployee(shiftId,pick);setPick("");await load()}
    catch(e){setError(/overlap|conflict|already/i.test(e instanceof Error?e.message:JSON.stringify(e))?"That guard is already assigned to an overlapping shift.":"Unable to assign guard.")}
  }
  async function remove(id:string){try{await removeAssignment(id);await load()}catch{setError("Unable to remove assignment.")}}
  const taken=new Set(assigned.map(a=>String(a.employee_id)));
  return <div role="dialog" aria-label="Shift assignments" className="fixed inset-0 z-30 grid place-items-center bg-slate-950/40 p-4">
    <Card className="w-full max-w-md p-5">
      <div className="flex items-center justify-between"><h3 className="font-bold">Assigned guards</h3><button type="button" aria-label="Close" onClick={onClose} className="grid size-8 place-items-center rounded-lg border"><X size={15}/></button></div>
      {loading?<div className="grid min-h-24 place-items-center"><Spinner/></div>:<ul className="mt-4 divide-y text-sm">{assigned.length===0&&<li className="py-3 text-slate-500">No guards assigned yet.</li>}
        {assigned.map(a=>{const e=a.employees as {full_name?:string;employee_number?:string}|null;return <li key={String(a.id)} className="flex items-center justify-between py-3"><span>{e?.full_name??String(a.employee_id)} <span className="text-xs text-slate-400">{e?.employee_number}</span></span>{canEdit&&<button type="button" onClick={()=>void remove(String(a.id))} className="text-xs font-semibold text-rose-600">Remove</button>}</li>})}</ul>}
      {canEdit&&<div className="mt-4 flex gap-2"><Select aria-label="Guard" value={pick} onChange={e=>setPick(e.target.value)}><option value="">Select guard…</option>{people.filter(p=>!taken.has(p.value)).map(p=><option key={p.value} value={p.value}>{p.label}</option>)}</Select><Button onClick={()=>void add()} disabled={!pick}>Assign</Button></div>}
      {error&&<div className="mt-3"><ErrorState message={error}/></div>}
    </Card>
  </div>;
}

export default function RosterPage({profile}:{profile:Profile}){
  const[open,setOpen]=useState<string|null>(null);
  const cfg={...resourceConfigs.shifts,extraActions:(r:Row)=><button type="button" aria-label="Assign guards" onClick={()=>setOpen(String(r.id))} className="grid size-8 place-items-center rounded-lg border"><Users size={14}/></button>};
  return <>
    <ResourceManager config={cfg} role={profile.role}/>
    {open&&<AssignPanel shiftId={open} canEdit={(cfg.writeRoles as readonly string[]).includes(profile.role)} onClose={()=>setOpen(null)}/>}
  </>;
}
