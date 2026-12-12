import {useState} from "react";
import {Bell,Plus} from "lucide-react";
import {Button,Input,Select} from "../components/ui";
import {AsyncBoundary,Badge,DataTable,Field,Form,Modal,Notice,PageHeader,Section,errorMessage,useLoad} from "../components/kit";
import {useLookups} from "../components/lookups";
import {can} from "../lib/roles";
import type {Profile} from "../types";
import {firstError,requiredText} from "../lib/validation";
import {addComplianceItem,documentUrl,generateExpiryNotifications,listCompliance,listEmployees,listGaps,listRequirements,listSites,renewCompliance,saveRequirement,uploadDocument,verifyCompliance,type ComplianceRow} from "../services/operations";

const eff={valid:"ok",expiring:"warn",expired:"bad",unverified:"info",rejected:"bad",superseded:"muted"} as const;
const gapKind={missing:"bad",expired:"bad",unverified:"warn"} as const;

export default function CompliancePage({profile}:{profile:Profile}){
  const items=useLoad(listCompliance,[]);const gaps=useLoad(listGaps,[]);const reqs=useLoad(listRequirements,[]);const look=useLookups();
  const[panel,setPanel]=useState<null|"record"|"req"|{renew:ComplianceRow}>(null);const[msg,setMsg]=useState<{k:"success"|"error";t:string}|null>(null);
  const done=async(t:string)=>{setPanel(null);setMsg({k:"success",t});await Promise.all([items.reload(),gaps.reload(),reqs.reload()])};
  const fail=(e:unknown)=>setMsg({k:"error",t:errorMessage(e)});
  const who=(r:ComplianceRow)=>(r.subject_name!==""?r.subject_name:null)??(r.employee_id?look.data?.employees.get(r.employee_id):r.site_id?look.data?.sites.get(r.site_id):null)??"—";
  const live=(items.data??[]).filter(i=>!i.superseded_by);
  const counts={expired:live.filter(i=>i.effective_status==="expired").length,expiring:live.filter(i=>i.effective_status==="expiring").length,unverified:live.filter(i=>i.effective_status==="unverified").length};
  return <div className="space-y-6"><PageHeader eyebrow="Governance" title="Compliance" description="Status is calculated by the database from expiry dates and verification state. Expiry warning windows are configurable per tenant and per requirement. A document counts as valid only after it has been verified."
    actions={<>{can(profile.role,"recordCompliance")&&<Button onClick={()=>setPanel("record")}><Plus size={16}/>Record document</Button>}{can(profile.role,"manageRequirements")&&<><Button className="bg-white !text-slate-800 ring-1 ring-slate-200" onClick={()=>setPanel("req")}>Requirements</Button><Button className="bg-white !text-slate-800 ring-1 ring-slate-200" onClick={()=>void generateExpiryNotifications().then(n=>setMsg({k:"success",t:`${String(n)} new expiry notification(s) generated (duplicates are suppressed).`})).catch(fail)}><Bell size={16}/>Send expiry alerts</Button></>}</>}/>
    {msg&&<Notice kind={msg.k} onClose={()=>setMsg(null)}>{msg.t}</Notice>}
    <div className="grid gap-3 sm:grid-cols-4">{[["Expired",counts.expired,"bad"],["Expiring soon",counts.expiring,"warn"],["Awaiting verification",counts.unverified,"info"],["Mandatory gaps",gaps.data?.length??0,"bad"]].map(([l,n,k])=><div key={String(l)} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200"><p className="text-xs text-slate-500">{l}</p><p className="text-2xl font-bold">{n}</p><Badge kind={k as "bad"}>{n===0?"clear":"attention"}</Badge></div>)}</div>
    <Section title="Mandatory requirement gaps"><AsyncBoundary state={gaps} isEmpty={d=>d.length===0} emptyTitle="No gaps" emptyText="Every subject covered by a mandatory requirement has a current verified document.">{d=><DataTable rows={d} rowKey="subject_id" columns={[{key:"subject_name",label:"Subject"},{key:"subject_type",label:"Type"},{key:"requirement_name",label:"Requirement"},{key:"gap",label:"Gap",render:r=><Badge kind={gapKind[r.gap]}>{String(r.gap)}</Badge>}]}/>}</AsyncBoundary></Section>
    <Section title="Documents"><AsyncBoundary state={items} isEmpty={()=>live.length===0} emptyTitle="No compliance documents yet" emptyText="Record licences, certificates and permits to start tracking expiry.">{()=><DataTable rows={live} columns={[
      {key:"subject_name",label:"Subject",render:r=>who(r)},{key:"document_type",label:"Document"},{key:"document_number",label:"No."},{key:"expiry_date",label:"Expires"},
      {key:"effective_status",label:"Status",render:r=><Badge kind={eff[r.effective_status as keyof typeof eff]}>{String(r.effective_status)}</Badge>},{key:"days_to_expiry",label:"Days left"},
      {key:"_a",label:"",render:r=>{const row=r;return <div className="flex gap-3 text-xs font-semibold text-cyan-700">
        {row.storage_path&&<button type="button" onClick={()=>void documentUrl(row.storage_path!).then(u=>window.open(u,"_blank","noopener")).catch(fail)}>View</button>}
        {can(profile.role,"verifyCompliance")&&row.verification_status==="pending"&&<><button type="button" onClick={()=>void verifyCompliance(row.id,true).then(()=>done("Document verified.")).catch(fail)}>Verify</button><button type="button" onClick={()=>void verifyCompliance(row.id,false,"Rejected by reviewer").then(()=>done("Document rejected.")).catch(fail)}>Reject</button></>}
        {can(profile.role,"recordCompliance")&&<button type="button" onClick={()=>setPanel({renew:row})}>Renew</button>}</div>}}]}/>}</AsyncBoundary></Section>
    {panel==="record"&&<RecordForm onClose={()=>setPanel(null)} onDone={done}/>}
    {panel==="req"&&<RequirementForm reqs={reqs.data??[]} onClose={()=>setPanel(null)} onDone={done}/>}
    {panel&&typeof panel==="object"&&<RenewForm item={panel.renew} onClose={()=>setPanel(null)} onDone={done}/>}</div>;
}

function RecordForm({onClose,onDone}:{onClose:()=>void;onDone:(m:string)=>Promise<void>}){
  const o=useLoad(async()=>({e:await listEmployees(),s:await listSites(),r:await listRequirements()}),[]);
  const[v,setV]=useState({subject:"",req:"",type:"",number:"",issue:"",expiry:""});const[file,setFile]=useState<File|null>(null);
  return <Modal title="Record compliance document" onClose={onClose}><AsyncBoundary state={o}>{d=><Form submitLabel="Save" onSubmit={async()=>{
    const [kind,id]=v.subject.split(":");const e=firstError(v.subject?null:"Select the employee or site.",requiredText(v.type,"Document type"));if(e)throw new Error(e);
    if(v.issue&&v.expiry&&v.expiry<v.issue)throw new Error("Expiry date must be after the issue date.");
    const path=file?await uploadDocument(file,"compliance"):null;const name=kind==="e"?String(d.e.find(x=>String(x.id)===id)?.full_name??""):String(d.s.find(x=>String(x.id)===id)?.name??"");
    await addComplianceItem({employee_id:kind==="e"?id:null,site_id:kind==="s"?id:null,requirement_id:v.req||null,subject_name:name,document_type:v.type.trim(),document_number:v.number.trim()||null,issue_date:v.issue||null,expiry_date:v.expiry||null,storage_path:path});await onDone("Document recorded. It is unverified until a compliance officer approves it.")}}>
    <Field label="Subject *">{id=><Select id={id} value={v.subject} onChange={e=>setV({...v,subject:e.target.value})}><option value="">Select…</option><optgroup label="Employees">{d.e.map(x=><option key={String(x.id)} value={`e:${String(x.id)}`}>{String(x.full_name)}</option>)}</optgroup><optgroup label="Sites">{d.s.map(x=><option key={String(x.id)} value={`s:${String(x.id)}`}>{String(x.name)}</option>)}</optgroup></Select>}</Field>
    <Field label="Requirement">{id=><Select id={id} value={v.req} onChange={e=>{const r=d.r.find(x=>String(x.id)===e.target.value);setV({...v,req:e.target.value,type:r?String(r.document_type):v.type})}}><option value="">None</option>{d.r.map(x=><option key={String(x.id)} value={String(x.id)}>{String(x.name)}</option>)}</Select>}</Field>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="Document type *">{id=><Input id={id} value={v.type} onChange={e=>setV({...v,type:e.target.value})}/>}</Field><Field label="Number">{id=><Input id={id} value={v.number} onChange={e=>setV({...v,number:e.target.value})}/>}</Field>
      <Field label="Issued">{id=><Input id={id} type="date" value={v.issue} onChange={e=>setV({...v,issue:e.target.value})}/>}</Field><Field label="Expires">{id=><Input id={id} type="date" value={v.expiry} onChange={e=>setV({...v,expiry:e.target.value})}/>}</Field></div>
    <Field label="Scan / photo (PDF or image, max 10 MB)">{id=><input id={id} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e=>setFile(e.target.files?.[0]??null)}/>}</Field></Form>}</AsyncBoundary></Modal>;
}
function RenewForm({item,onClose,onDone}:{item:ComplianceRow;onClose:()=>void;onDone:(m:string)=>Promise<void>}){
  const[v,setV]=useState({issue:"",expiry:"",number:item.document_number??""});const[file,setFile]=useState<File|null>(null);
  return <Modal title={`Renew ${item.document_type}`} onClose={onClose}><Form submitLabel="Renew" onSubmit={async()=>{if(!v.issue||!v.expiry)throw new Error("Issue and expiry dates are required.");if(v.expiry<=v.issue)throw new Error("Expiry must be after the issue date.");
    const path=file?await uploadDocument(file,"compliance"):null;await renewCompliance(item.id,v.issue,v.expiry,v.number||null,path);await onDone("Renewed. The previous record is kept as history; the new one awaits verification.")}}>
    <div className="grid gap-3 sm:grid-cols-3"><Field label="Issued *">{id=><Input id={id} type="date" value={v.issue} onChange={e=>setV({...v,issue:e.target.value})}/>}</Field><Field label="Expires *">{id=><Input id={id} type="date" value={v.expiry} onChange={e=>setV({...v,expiry:e.target.value})}/>}</Field><Field label="Number">{id=><Input id={id} value={v.number} onChange={e=>setV({...v,number:e.target.value})}/>}</Field></div>
    <Field label="New document">{id=><input id={id} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e=>setFile(e.target.files?.[0]??null)}/>}</Field></Form></Modal>;
}
function RequirementForm({reqs,onClose,onDone}:{reqs:Awaited<ReturnType<typeof listRequirements>>;onClose:()=>void;onDone:(m:string)=>Promise<void>}){
  const[v,setV]=useState({name:"",type:"",applies:"employee" as "employee"|"site",warn:"",validity:"",mandatory:true});
  return <Modal title="Compliance requirements" onClose={onClose}><ul className="mb-3 space-y-1 text-sm">{reqs.map(r=><li key={String(r.id)}>{String(r.name)} <Badge>{String(r.applies_to)}</Badge> {r.mandatory?<Badge kind="warn">mandatory</Badge>:null}</li>)}{reqs.length===0&&<li className="text-slate-500">None yet.</li>}</ul>
    <Form submitLabel="Add requirement" onSubmit={async()=>{const e=firstError(requiredText(v.name,"Name"),requiredText(v.type,"Document type"));if(e)throw new Error(e);
      await saveRequirement({name:v.name.trim(),document_type:v.type.trim(),applies_to:v.applies,mandatory:v.mandatory,warning_days:v.warn?+v.warn:null,validity_months:v.validity?+v.validity:null});await onDone("Requirement saved.")}}>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Name *">{id=><Input id={id} value={v.name} onChange={e=>setV({...v,name:e.target.value})}/>}</Field><Field label="Document type *">{id=><Input id={id} value={v.type} onChange={e=>setV({...v,type:e.target.value})}/>}</Field>
        <Field label="Applies to">{id=><Select id={id} value={v.applies} onChange={e=>setV({...v,applies:e.target.value as "employee"|"site"})}><option value="employee">Employees</option><option value="site">Sites</option></Select>}</Field>
        <Field label="Warning days" hint="Blank = tenant default">{id=><Input id={id} type="number" min={1} value={v.warn} onChange={e=>setV({...v,warn:e.target.value})}/>}</Field><Field label="Validity (months)">{id=><Input id={id} type="number" min={1} value={v.validity} onChange={e=>setV({...v,validity:e.target.value})}/>}</Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.mandatory} onChange={e=>setV({...v,mandatory:e.target.checked})}/>Mandatory</label></div></Form></Modal>;
}
