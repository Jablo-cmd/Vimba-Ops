import {useState} from "react";
import {Pencil,Plus,Power,UserMinus} from "lucide-react";
import {Button,Card,Input,Select} from "../components/ui";
import {AsyncBoundary,Badge,ConfirmDialog,DataTable,Field,Form,Modal,Notice,PageHeader,useLoad,type Column} from "../components/kit";
import {can,type Role} from "../lib/roles";
import {coordinatePair,firstError,optionalCoordinate,optionalEmail,optionalPhone,requiredText} from "../lib/validation";
import {isISODate} from "../lib/dateRange";
import {addNextOfKin,listClients,listContracts,listEmployees,listEmploymentHistory,listNextOfKin,listPosts,listSites,offboardEmployee,saveClient,saveContract,saveEmployee,savePost,saveSite,setRecordStatus} from "../services/operations";

type Kind="clients"|"sites"|"posts"|"workforce"|"contracts";
type Opt={value:string;label:string};
type FieldDef={name:string;label:string;type?:"text"|"email"|"tel"|"number"|"date"|"select"|"textarea";required?:boolean;options?:keyof Lookups;hint?:string;validate?:(v:string,all:Record<string,string>)=>string|null};
type Lookups={clients:Opt[];sites:Opt[];contracts:Opt[]};

const text=(label:string,name:string,required=false,max=200):FieldDef=>({name,label,required,validate:v=>required?requiredText(v,label,max):v.length>max?`${label} is too long.`:null});
const CONFIG:Record<Kind,{title:string;description:string;fields:FieldDef[];columns:string[];statusField?:string;table?:"clients"|"sites"|"posts"}>={
  clients:{title:"Clients",description:"Customer organisations. Deactivate a client instead of deleting it so history is preserved.",table:"clients",statusField:"status",columns:["name","account_number","billing_email","phone","status"],
    fields:[text("Client name","name",true),text("Account number","account_number"),{name:"billing_email",label:"Billing email",type:"email",validate:optionalEmail},{name:"phone",label:"Phone",type:"tel",validate:optionalPhone},text("Address","address",false,300),{name:"notes",label:"Notes",type:"textarea"}]},
  sites:{title:"Sites",description:"Client locations with address, coordinates and geofence used for GPS-assisted attendance and patrols.",table:"sites",statusField:"status",columns:["name","client","city","province","status"],
    fields:[text("Site name","name",true),{name:"client_id",label:"Client",type:"select",options:"clients"},{name:"contract_id",label:"Contract",type:"select",options:"contracts"},text("Address","address_line",false,300),text("City","city"),text("Province","province"),text("Postal code","postal_code",false,20),
      {name:"latitude",label:"Latitude",type:"number",validate:(v,a)=>firstError(optionalCoordinate(v,"lat"),coordinatePair(v,a.longitude??""))},{name:"longitude",label:"Longitude",type:"number",validate:v=>optionalCoordinate(v,"lng")},
      {name:"geofence_radius_m",label:"Geofence radius (m)",type:"number",hint:"Blank uses the company default.",validate:v=>!v.trim()||(Number.isInteger(+v)&&+v>=10&&+v<=5000)?null:"Enter a whole number between 10 and 5000."},
      text("Operating hours","operating_hours"),text("Site manager","site_manager"),{name:"instructions",label:"Site instructions",type:"textarea"},{name:"risk_notes",label:"Risk notes",type:"textarea"}]},
  posts:{title:"Posts",description:"Guard posts within a site and their staffing requirement.",table:"posts",statusField:"status",columns:["name","site","post_type","required_staff","status"],
    fields:[text("Post name","name",true),{name:"site_id",label:"Site",type:"select",options:"sites",required:true,validate:v=>v?null:"Select a site."},text("Post type","post_type"),
      {name:"required_staff",label:"Required staff",type:"number",required:true,validate:v=>Number.isInteger(+v)&&+v>=1&&+v<=100?null:"Enter a whole number between 1 and 100."},{name:"instructions",label:"Post instructions",type:"textarea"}]},
  workforce:{title:"Workforce",description:"Employee registry. Next-of-kin and history are visible to HR and administrators only.",columns:["employee_number","full_name","rank","site","employment_status"],
    fields:[text("Employee number","employee_number",true,50),text("Full name","full_name",true),text("Rank","rank"),{name:"email",label:"Email",type:"email",validate:optionalEmail},{name:"phone",label:"Phone",type:"tel",validate:optionalPhone},text("Department","department"),
      {name:"site_id",label:"Assigned site",type:"select",options:"sites"},{name:"hire_date",label:"Hire date",type:"date",validate:v=>!v||isISODate(v)?null:"Enter a valid date."}]},
  contracts:{title:"Contracts & SLA targets",description:"Contractual service targets. SLA reporting only evaluates a target that is configured here.",columns:["contract_number","client","start_date","end_date","sla_incident_response_minutes","status"],
    fields:[text("Contract number","contract_number",true,50),{name:"client_id",label:"Client",type:"select",options:"clients",required:true,validate:v=>v?null:"Select a client."},
      {name:"start_date",label:"Start date",type:"date",required:true,validate:v=>isISODate(v)?null:"Enter a valid start date."},{name:"end_date",label:"End date",type:"date",validate:(v,a)=>!v?null:!isISODate(v)?"Enter a valid date.":v<(a.start_date??"")?"End must not precede start.":null},
      {name:"sla_incident_response_minutes",label:"Incident response target (minutes)",type:"number",validate:v=>!v||(Number.isInteger(+v)&&+v>0)?null:"Enter a positive whole number."},
      {name:"sla_incident_resolution_hours",label:"Incident resolution target (hours)",type:"number",validate:v=>!v||(Number.isInteger(+v)&&+v>0)?null:"Enter a positive whole number."}]},
};
const NUMERIC=new Set(["latitude","longitude","geofence_radius_m","required_staff","sla_incident_response_minutes","sla_incident_resolution_hours"]);

function toPayload(fields:FieldDef[],v:Record<string,string>){
  const out:Record<string,unknown>={};
  for(const f of fields){const raw=(v[f.name]??"").trim();out[f.name]=raw===""?(f.required?raw:null):NUMERIC.has(f.name)?Number(raw):raw}
  return out;
}

export default function ManagePage({kind,role}:{kind:Kind;role:Role}){
  const c=CONFIG[kind];
  const canWrite=kind==="workforce"?can(role,"manageEmployees"):can(role,"manageStructure");
  const data=useLoad(async()=>{
    const[clients,sites,contracts]=await Promise.all([listClients(),listSites(),listContracts()]);
    const rows=kind==="clients"?clients:kind==="sites"?sites:kind==="posts"?await listPosts():kind==="workforce"?await listEmployees():contracts;
    return{rows:rows,lookups:{clients:clients.map(x=>({value:String(x.id),label:String(x.name)})),sites:sites.map(x=>({value:String(x.id),label:String(x.name)})),contracts:contracts.map(x=>({value:String(x.id),label:String(x.contract_number)}))} satisfies Lookups};
  },[kind]);
  const[editing,setEditing]=useState<{row:Record<string,unknown>|null}|null>(null);
  const[toggle,setToggle]=useState<Record<string,unknown>|null>(null);
  const[offboard,setOffboard]=useState<Record<string,unknown>|null>(null);
  const[detail,setDetail]=useState<Record<string,unknown>|null>(null);
  const[msg,setMsg]=useState("");const[busy,setBusy]=useState(false);const[err,setErr]=useState("");
  const name=(opts:Opt[],id:unknown)=>opts.find(o=>o.value===id)?.label??"—";
  const lk=data.data?.lookups;
  const cols:Column<Record<string,unknown>>[]=c.columns.map(k=>({key:k,label:k.replaceAll("_"," "),render:r=>{
    if(k==="client")return name(lk?.clients??[],r.client_id);if(k==="site")return name(lk?.sites??[],r.site_id);
    if(k==="status"||k==="employment_status")return <Badge kind={r[k]==="active"?"ok":"muted"}>{String(r[k])}</Badge>;return String(r[k]??"—")}}));
  cols.push({key:"_actions",label:"",render:r=><div className="flex gap-1">
    {canWrite&&<button type="button" aria-label={`Edit ${String(r.name??r.full_name??r.contract_number)}`} className="rounded-lg p-2 hover:bg-slate-100" onClick={()=>setEditing({row:r})}><Pencil size={15}/></button>}
    {canWrite&&c.table&&<button type="button" aria-label={r.status==="active"?"Deactivate":"Reactivate"} className="rounded-lg p-2 hover:bg-slate-100" onClick={()=>setToggle(r)}><Power size={15}/></button>}
    {kind==="workforce"&&can(role,"offboard")&&r.employment_status==="active"&&<button type="button" aria-label="Offboard employee" className="rounded-lg p-2 hover:bg-slate-100" onClick={()=>setOffboard(r)}><UserMinus size={15}/></button>}
    {kind==="workforce"&&can(role,"viewHrDetail")&&<button type="button" className="rounded-lg px-2 text-xs font-semibold text-cyan-700 hover:bg-slate-100" onClick={()=>setDetail(r)}>HR file</button>}</div>});
  async function confirmToggle(){
    if(!toggle||!c.table)return;setBusy(true);setErr("");
    try{await setRecordStatus(c.table,String(toggle.id),toggle.status==="active"?"inactive":"active");setMsg(`${c.title.replace(/s$/,"")} ${toggle.status==="active"?"deactivated":"reactivated"}.`);setToggle(null);await data.reload()}
    catch(e){setErr(e instanceof Error?e.message:"Update failed")}finally{setBusy(false)}
  }
  return <div className="space-y-6"><PageHeader eyebrow="Operations" title={c.title} description={c.description} actions={canWrite&&<Button onClick={()=>setEditing({row:null})}><Plus size={16}/>New</Button>}/>
    {msg&&<Notice kind="success" onClose={()=>setMsg("")}>{msg}</Notice>}{err&&<Notice kind="error" onClose={()=>setErr("")}>{err}</Notice>}
    <Card><AsyncBoundary state={data} isEmpty={d=>d.rows.length===0} emptyTitle={`No ${c.title.toLowerCase()} yet`} emptyText={canWrite?"Use New to create the first record.":"Nothing visible to your role."}>{d=><DataTable rows={d.rows} columns={cols}/>}</AsyncBoundary></Card>
    {editing&&lk&&<RecordForm kind={kind} row={editing.row} lookups={lk} onClose={()=>setEditing(null)} onSaved={async m=>{setEditing(null);setMsg(m);await data.reload()}}/>}
    {toggle&&<ConfirmDialog title={toggle.status==="active"?"Deactivate record?":"Reactivate record?"} message={toggle.status==="active"?"The record is kept for history but will no longer be selectable for new work.":"The record becomes active again."} confirmLabel={toggle.status==="active"?"Deactivate":"Reactivate"} busy={busy} onCancel={()=>setToggle(null)} onConfirm={()=>void confirmToggle()}/>}
    {offboard&&<OffboardForm row={offboard} onClose={()=>setOffboard(null)} onDone={async()=>{setOffboard(null);setMsg("Employee offboarded. Future assignments were cancelled and the login deactivated.");await data.reload()}}/>}
    {detail&&<HrFile row={detail} onClose={()=>setDetail(null)}/>}</div>;
}

function RecordForm({kind,row,lookups,onClose,onSaved}:{kind:Kind;row:Record<string,unknown>|null;lookups:Lookups;onClose:()=>void;onSaved:(m:string)=>Promise<void>}){
  const c=CONFIG[kind];
  const[v,setV]=useState<Record<string,string>>(()=>Object.fromEntries(c.fields.map(f=>[f.name,row?.[f.name]==null?(f.name==="required_staff"&&!row?"1":""):String(row[f.name])])));
  const[errors,setErrors]=useState<Record<string,string|null>>({});
  async function submit(){
    const next:Record<string,string|null>={};
    for(const f of c.fields){const val=v[f.name]??"";next[f.name]=f.validate?f.validate(val,v):(f.required&&!val.trim()?`${f.label} is required.`:null)}
    setErrors(next);if(Object.values(next).some(Boolean))throw new Error("Please correct the highlighted fields.");
    const p=toPayload(c.fields,v);const id=row?String(row.id):undefined;
    if(kind==="clients")await saveClient(p as Parameters<typeof saveClient>[0],id);
    else if(kind==="sites")await saveSite(p as Parameters<typeof saveSite>[0],id);
    else if(kind==="posts")await savePost(p as Parameters<typeof savePost>[0],id);
    else if(kind==="workforce")await saveEmployee(p as Parameters<typeof saveEmployee>[0],id);
    else await saveContract(p as Parameters<typeof saveContract>[0],id);
    await onSaved(row?"Changes saved.":"Record created.");
  }
  return <Modal title={`${row?"Edit":"New"} ${c.title.replace(/s$/,"").toLowerCase()}`} onClose={onClose}>
    <Form onSubmit={submit} submitLabel={row?"Save changes":"Create"}>{c.fields.map(f=><Field key={f.name} label={f.label+(f.required?" *":"")} error={errors[f.name]} hint={f.hint}>{id=>
      f.type==="select"?<Select id={id} value={v[f.name]??""} onChange={e=>setV({...v,[f.name]:e.target.value})}><option value="">— none —</option>{lookups[f.options!].map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</Select>
      :f.type==="textarea"?<textarea id={id} rows={3} className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm" value={v[f.name]??""} onChange={e=>setV({...v,[f.name]:e.target.value})}/>
      :<Input id={id} type={f.type==="number"?"number":f.type??"text"} step={f.type==="number"?"any":undefined} value={v[f.name]??""} onChange={e=>setV({...v,[f.name]:e.target.value})} aria-invalid={!!errors[f.name]}/>}</Field>)}</Form></Modal>;
}

function OffboardForm({row,onClose,onDone}:{row:Record<string,unknown>;onClose:()=>void;onDone:()=>Promise<void>}){
  const[reason,setReason]=useState("");const[date,setDate]=useState(new Date().toISOString().slice(0,10));
  return <Modal title={`Offboard ${String(row.full_name)}`} onClose={onClose}><Form submitLabel="Offboard employee" onSubmit={async()=>{
    const e=firstError(requiredText(reason,"Reason",300),isISODate(date)?null:"Enter a valid date.");if(e)throw new Error(e);await offboardEmployee(String(row.id),date,reason.trim());await onDone()}}>
    <Notice kind="error">This deactivates the employee and their login and cancels future shift assignments. It cannot be undone from this screen.</Notice>
    <Field label="Termination date">{id=><Input id={id} type="date" value={date} onChange={e=>setDate(e.target.value)}/>}</Field>
    <Field label="Reason *">{id=><Input id={id} value={reason} onChange={e=>setReason(e.target.value)}/>}</Field></Form></Modal>;
}

function HrFile({row,onClose}:{row:Record<string,unknown>;onClose:()=>void}){
  const id=String(row.id);
  const kin=useLoad(()=>listNextOfKin(id),[id]);const hist=useLoad(()=>listEmploymentHistory(id),[id]);
  const[f,setF]=useState({full_name:"",relationship:"",phone:""});
  return <Modal title={`${String(row.full_name)} – HR file`} onClose={onClose}>
    <h4 className="text-sm font-bold">Next of kin</h4>
    <AsyncBoundary state={kin} isEmpty={d=>d.length===0} emptyTitle="None recorded" emptyText="Only collect what is needed for emergency contact.">{d=><ul className="mb-3 text-sm">{d.map(k=><li key={String(k.id)}>{String(k.full_name)} ({String(k.relationship)}) – {String(k.phone)}</li>)}</ul>}</AsyncBoundary>
    <Form submitLabel="Add next of kin" onSubmit={async()=>{const e=firstError(requiredText(f.full_name,"Name"),requiredText(f.relationship,"Relationship"),optionalPhone(f.phone)??requiredText(f.phone,"Phone"));if(e)throw new Error(e);await addNextOfKin(id,{full_name:f.full_name.trim(),relationship:f.relationship.trim(),phone:f.phone.trim()});setF({full_name:"",relationship:"",phone:""});await kin.reload()}}>
      <div className="grid gap-2 sm:grid-cols-3"><Input aria-label="Name" placeholder="Name" value={f.full_name} onChange={e=>setF({...f,full_name:e.target.value})}/><Input aria-label="Relationship" placeholder="Relationship" value={f.relationship} onChange={e=>setF({...f,relationship:e.target.value})}/><Input aria-label="Phone" placeholder="Phone" value={f.phone} onChange={e=>setF({...f,phone:e.target.value})}/></div></Form>
    <h4 className="mt-5 text-sm font-bold">Employment history</h4>
    <AsyncBoundary state={hist} isEmpty={d=>d.length===0} emptyTitle="No history">{d=><ul className="space-y-1 text-sm">{d.map(h=><li key={String(h.id)}><span className="font-semibold">{String(h.effective_date)}</span> {String(h.event_type).replaceAll("_"," ")} <span className="text-slate-400">{JSON.stringify(h.details)}</span></li>)}</ul>}</AsyncBoundary></Modal>;
}
