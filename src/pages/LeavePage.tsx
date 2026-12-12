import {useCallback,useEffect,useState} from "react";
import {Check,X} from "lucide-react";
import {submitLeaveRequest,listLeaveRequests} from "../services/api";
import {lookupOptions,type LookupOption,type Row} from "../services/crud";
import {setLeaveStatus} from "../services/workflows";
import {Button,Card,Input,Select,Empty,Spinner} from "../components/ui";
import ErrorState from "../components/ErrorState";
import ResourceManager from "../components/ResourceManager";
import {isValidDateRange} from "../lib/date";
import {resourceConfigs} from "./resources";
import type {Profile} from "../types";

const APPROVERS=["platform_owner","super_administrator","administrator","operations_manager","area_manager","hr"];

export default function LeavePage({profile}:{profile:Profile}){
  const[rows,setRows]=useState<Row[]>([]);
  const[types,setTypes]=useState<LookupOption[]>([]);
  const[people,setPeople]=useState<LookupOption[]>([]);
  const[leaveTypeId,setLeaveTypeId]=useState("");const[start,setStart]=useState("");const[end,setEnd]=useState("");
  const[loadError,setLoadError]=useState("");const[formError,setFormError]=useState("");
  const[loading,setLoading]=useState(true);const[busy,setBusy]=useState(false);
  const canApprove=APPROVERS.includes(profile.role);
  const canRequest=!!profile.employee_id;

  const load=useCallback(async()=>{
    setLoadError("");setLoading(true);
    try{
      const[r,t]=await Promise.all([listLeaveRequests(),lookupOptions("leave_types","name")]);
      setRows(r);setTypes(t);
      if(canApprove)setPeople(await lookupOptions("employees","full_name"));
    }catch{setLoadError("Unable to load leave requests.")}finally{setLoading(false)}
  },[canApprove]);
  useEffect(()=>{void load()},[load]);

  async function submit(e:React.FormEvent){
    e.preventDefault();if(busy)return;setFormError("");setBusy(true);
    try{
      if(!leaveTypeId)throw new Error("type");
      if(!isValidDateRange(start,end))throw new Error("range");
      await submitLeaveRequest({leaveTypeId,startDate:start,endDate:end});
      setLeaveTypeId("");setStart("");setEnd("");await load();
    }catch(err){setFormError(err instanceof Error&&err.message==="range"?"Start date must be on or before end date.":"Unable to submit leave. Please check the details and try again.")}
    finally{setBusy(false)}
  }
  async function decide(id:string,status:"approved"|"rejected"){
    try{await setLeaveStatus(id,status);await load()}catch{setLoadError("Unable to update the request.")}
  }
  const label=(list:LookupOption[],v:unknown)=>list.find(o=>o.value===v)?.label??"—";

  return <div className="space-y-6">
    <div><p className="text-sm font-semibold text-cyan-700">Workforce management</p><h2 className="text-3xl font-bold">Leave</h2></div>
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[420px_minmax(0,1fr)]">
      {canRequest&&<Card className="p-5"><h3 className="font-bold">New request</h3><p className="mt-1 text-xs text-slate-500">Submitted for your linked employee record.</p>
        <form onSubmit={e=>void submit(e)} className="mt-5 space-y-4">
          <label className="block text-xs font-semibold">Leave type<Select required value={leaveTypeId} onChange={e=>setLeaveTypeId(e.target.value)} className="mt-2"><option value="">Select…</option>{types.map(t=><option key={t.value} value={t.value}>{t.label}</option>)}</Select></label>
          <div className="grid grid-cols-2 gap-3"><label className="text-xs font-semibold">Start<Input required type="date" value={start} onChange={e=>setStart(e.target.value)} className="mt-2"/></label><label className="text-xs font-semibold">End<Input required type="date" value={end} onChange={e=>setEnd(e.target.value)} className="mt-2"/></label></div>
          {formError&&<ErrorState message={formError}/>}
          <Button type="submit" className="w-full" disabled={busy}>{busy?"Submitting…":"Submit request"}</Button>
        </form></Card>}
      <Card className={canRequest?"":"xl:col-span-2"}>
        {loadError?<ErrorState message={loadError} onRetry={()=>void load()}/>:loading?<div className="grid min-h-48 place-items-center"><Spinner/></div>:rows.length===0?<Empty title="No leave requests" description="Requests appear here and feed roster coverage checks."/>:
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase"><tr>{["employee","type","start","end","status",...(canApprove?["decision"]:[])].map(x=><th key={x} className="px-5 py-3">{x}</th>)}</tr></thead>
          <tbody className="divide-y">{rows.map(r=><tr key={String(r.id)}><td className="px-5 py-4">{canApprove?label(people,r.employee_id):"You"}</td><td className="px-5 py-4">{label(types,r.leave_type_id)}</td><td className="px-5 py-4">{String(r.start_date)}</td><td className="px-5 py-4">{String(r.end_date)}</td><td className="px-5 py-4">{String(r.status)}</td>
            {canApprove&&<td className="px-5 py-4">{r.status==="pending"&&<div className="flex gap-1"><button type="button" aria-label="Approve" onClick={()=>void decide(String(r.id),"approved")} className="grid size-8 place-items-center rounded-lg border text-emerald-600"><Check size={14}/></button><button type="button" aria-label="Reject" onClick={()=>void decide(String(r.id),"rejected")} className="grid size-8 place-items-center rounded-lg border text-rose-600"><X size={14}/></button></div>}</td>}</tr>)}</tbody></table></div>}
      </Card>
    </div>
    {APPROVERS.includes(profile.role)&&<ResourceManager config={resourceConfigs.leave_types} role={profile.role}/>}
  </div>;
}
