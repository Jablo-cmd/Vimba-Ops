import {useCallback,useEffect,useMemo,useState,type ReactNode} from "react";
import {Download,Pencil,Plus,RefreshCw,Search,Trash2,X} from "lucide-react";
import {Button,Card,Empty,Input,Select,Spinner} from "./ui";
import ErrorState from "./ErrorState";
import {coerceForm,deleteRow,insertRow,listAll,lookupOptions,updateRow,type LookupOption,type Row} from "../services/crud";
import {downloadCsv,toCsv} from "../lib/csv";
import {formatDateTime} from "../lib/date";
import type {Role} from "../lib/roles";

export type FieldType="text"|"number"|"date"|"datetime"|"textarea"|"select"|"lookup";
export type Field={name:string;label:string;type?:FieldType;required?:boolean;options?:string[];lookup?:{table:string;label:string};defaultValue?:string;max?:number};
export type Column={key:string;label:string;kind?:"date"|"datetime"|"badge";lookup?:string};

export type ResourceConfig={
  eyebrow:string;title:string;description:string;table:string;select:string;
  orderBy?:string;columns:Column[];fields:Field[];
  writeRoles:readonly Role[];deleteRoles?:readonly Role[];allowCreate?:boolean;allowDelete?:boolean;
  extraActions?:(row:Row,reload:()=>Promise<void>)=>ReactNode;
};

const fieldKey=(f:Field)=>f.name;
function toInputValue(f:Field,v:unknown):string{
  if(v===null||v===undefined)return "";
  if(f.type==="datetime"){const d=new Date(String(v));if(Number.isNaN(d.getTime()))return "";const p=(n:number)=>String(n).padStart(2,"0");return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`}
  return String(v);
}
const badgeTone=(v:string)=>/active|valid|completed|approved|resolved|closed|on_duty/.test(v)?"bg-emerald-50 text-emerald-700":/expir|pending|planned|open|review|medium/.test(v)?"bg-amber-50 text-amber-700":/critical|high|reject|expired|suspend|escalat|inactive/.test(v)?"bg-rose-50 text-rose-700":"bg-slate-100 text-slate-600";

export default function ResourceManager({config,role}:{config:ResourceConfig;role:Role}){
  const c=config;
  const canWrite=c.writeRoles.includes(role);
  const canDelete=c.allowDelete!==false&&(c.deleteRoles??["platform_owner","super_administrator","administrator"]).includes(role);
  const canCreate=canWrite&&c.allowCreate!==false;
  const[rows,setRows]=useState<Row[]>([]);
  const[lookups,setLookups]=useState<Record<string,LookupOption[]>>({});
  const[loading,setLoading]=useState(true);
  const[error,setError]=useState("");
  const[query,setQuery]=useState("");
  const[editing,setEditing]=useState<Row|"new"|null>(null);
  const[form,setForm]=useState<Record<string,string>>({});
  const[busy,setBusy]=useState(false);
  const[formError,setFormError]=useState("");

  const lookupFields=useMemo(()=>{
    const m=new Map<string,{table:string;label:string}>();
    c.fields.forEach(f=>{if(f.lookup)m.set(f.name,f.lookup)});
    c.columns.forEach(col=>{if(col.lookup){const f=c.fields.find(x=>x.name===col.key);if(f?.lookup)m.set(col.key,f.lookup)}});
    return m;
  },[c]);

  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{
      const[data,...opts]=(await Promise.all([listAll(c.table,c.select,c.orderBy),...[...lookupFields.values()].map(l=>lookupOptions(l.table,l.label))]));
      setRows(data);
      const next:Record<string,LookupOption[]>={};
      [...lookupFields.keys()].forEach((k,i)=>{next[k]=opts[i]!});
      setLookups(next);
    }catch{setError("Unable to load this workspace. Please try again.")}
    finally{setLoading(false)}
  },[c,lookupFields]);
  useEffect(()=>{void load()},[load]);

  const labelFor=(key:string,v:unknown)=>lookups[key]?.find(o=>o.value===v)?.label??String(v??"—");
  const display=(col:Column,r:Row)=>{
    const v=r[col.key];
    if(v===null||v===undefined||v==="")return "—";
    if(col.lookup||lookups[col.key])return labelFor(col.key,v);
    if(col.kind==="datetime")return formatDateTime(String(v));
    if(col.kind==="badge")return <span className={"rounded-full px-2.5 py-1 text-xs font-semibold "+badgeTone(String(v))}>{String(v).replace(/_/g," ")}</span>;
    return String(v);
  };

  const filtered=useMemo(()=>{
    const q=query.trim().toLowerCase();
    if(!q)return rows;
    return rows.filter(r=>c.columns.some(col=>String(lookups[col.key]?labelFor(col.key,r[col.key]):r[col.key]??"").toLowerCase().includes(q)));
  },[rows,query,lookups,c]);

  function openNew(){const f:Record<string,string>={};c.fields.forEach(x=>{f[fieldKey(x)]=x.defaultValue??""});setForm(f);setFormError("");setEditing("new")}
  function openEdit(r:Row){const f:Record<string,string>={};c.fields.forEach(x=>{f[fieldKey(x)]=toInputValue(x,r[x.name])});setForm(f);setFormError("");setEditing(r)}

  async function save(e:React.FormEvent){
    e.preventDefault();if(busy)return;setBusy(true);setFormError("");
    try{
      for(const f of c.fields)if(f.required&&!form[f.name]?.trim())throw new Error(f.label+" is required.");
      const types:Record<string,string>={};c.fields.forEach(f=>{types[f.name]=f.type??"text"});
      const values=coerceForm(Object.fromEntries(Object.entries(form).map(([k,v])=>[k,v.trim()])),types);
      if(editing==="new")await insertRow(c.table,values);else await updateRow(c.table,String((editing!).id),values);
      setEditing(null);await load();
    }catch(err){setFormError(err instanceof Error&&err.message.includes('required')?err.message:"Unable to save. Check the values and your permissions.")}
    finally{setBusy(false)}
  }

  async function remove(r:Row){
    if(!window.confirm("Delete this record? This cannot be undone."))return;
    try{await deleteRow(c.table,String(r.id));await load()}catch{setError("Unable to delete. You may not have permission, or the record is in use.")}
  }

  function exportCsv(){
    const cols=c.columns.map(x=>({key:x.key,label:x.label}));
    const out=filtered.map(r=>Object.fromEntries(c.columns.map(col=>[col.key,lookups[col.key]?labelFor(col.key,r[col.key]):r[col.key]])));
    downloadCsv(`${c.table}-${new Date().toISOString().slice(0,10)}.csv`,toCsv(out,cols));
  }

  return <div className="space-y-6">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div><p className="text-sm font-semibold text-cyan-700">{c.eyebrow}</p><h2 className="text-3xl font-bold">{c.title}</h2><p className="mt-2 text-sm text-slate-500">{c.description}</p></div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={()=>void load()} disabled={loading} className="!bg-white !text-slate-800 ring-1 ring-slate-200 hover:!bg-slate-50" aria-label="Refresh"><RefreshCw size={16}/>Refresh</Button>
        <Button onClick={exportCsv} disabled={loading||filtered.length===0} className="!bg-white !text-slate-800 hover:!bg-slate-50 ring-1 ring-slate-200"><Download size={16}/>Export CSV</Button>
        {canCreate&&<Button onClick={openNew}><Plus size={16}/>Add</Button>}
      </div>
    </div>

    {editing&&<Card className="p-5"><div className="flex items-center justify-between"><h3 className="font-bold">{editing==="new"?"Add record":"Edit record"}</h3><button type="button" aria-label="Close form" onClick={()=>setEditing(null)} className="grid size-8 place-items-center rounded-lg border"><X size={15}/></button></div>
      <form onSubmit={e=>void save(e)} className="mt-4 grid gap-4 sm:grid-cols-2">
        {c.fields.map(f=><label key={f.name} className={"block text-xs font-semibold "+(f.type==="textarea"?"sm:col-span-2":"")}>{f.label}{f.required&&" *"}
          {f.type==="textarea"?<textarea maxLength={f.max??2000} value={form[f.name]??""} onChange={e=>setForm({...form,[f.name]:e.target.value})} className="mt-2 min-h-24 w-full rounded-xl border border-slate-200 p-3 text-sm"/>
          :f.type==="select"?<Select value={form[f.name]??""} onChange={e=>setForm({...form,[f.name]:e.target.value})} className="mt-2">{!f.required&&<option value="">—</option>}{f.options?.map(o=><option key={o} value={o}>{o.replace(/_/g," ")}</option>)}</Select>
          :f.type==="lookup"?<Select value={form[f.name]??""} onChange={e=>setForm({...form,[f.name]:e.target.value})} className="mt-2"><option value="">{f.required?"Select…":"—"}</option>{lookups[f.name]?.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</Select>
          :<Input type={f.type==="datetime"?"datetime-local":f.type??"text"} maxLength={f.max??200} value={form[f.name]??""} onChange={e=>setForm({...form,[f.name]:e.target.value})} className="mt-2"/>}
        </label>)}
        {formError&&<div className="sm:col-span-2"><ErrorState message={formError}/></div>}
        <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={busy}>{busy?"Saving…":"Save"}</Button><Button onClick={()=>setEditing(null)} className="!bg-white !text-slate-800 ring-1 ring-slate-200 hover:!bg-slate-50">Cancel</Button></div>
      </form></Card>}

    <Card>
      <div className="flex items-center gap-2 border-b border-slate-100 p-4"><Search size={16} className="text-slate-400"/><input aria-label="Search" placeholder="Search…" value={query} onChange={e=>setQuery(e.target.value)} className="w-full bg-transparent text-sm outline-none"/><span className="shrink-0 text-xs text-slate-400">{filtered.length} of {rows.length}</span></div>
      {error?<ErrorState message={error} onRetry={()=>void load()}/>:loading?<div className="grid min-h-56 place-items-center"><Spinner/></div>:filtered.length===0?<Empty title={rows.length?"No matches":"No records yet"} description={rows.length?"Try a different search.":canCreate?"Use Add to create the first record.":"Records appear here once created."}/>
      :<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase"><tr>{c.columns.map(col=><th key={col.key} className="px-5 py-3">{col.label}</th>)}{(canWrite||c.extraActions)&&<th className="px-5 py-3 text-right">Actions</th>}</tr></thead>
        <tbody className="divide-y">{filtered.map(r=><tr key={String(r.id)}>{c.columns.map((col,i)=><td key={col.key} className={"px-5 py-4 "+(i===0?"font-medium":"")}>{display(col,r)}</td>)}
          {(canWrite||c.extraActions)&&<td className="px-5 py-4"><div className="flex justify-end gap-1">{c.extraActions?.(r,load)}{canWrite&&<button type="button" aria-label="Edit" onClick={()=>openEdit(r)} className="grid size-8 place-items-center rounded-lg border"><Pencil size={14}/></button>}{canDelete&&<button type="button" aria-label="Delete" onClick={()=>void remove(r)} className="grid size-8 place-items-center rounded-lg border text-rose-600"><Trash2 size={14}/></button>}</div></td>}
        </tr>)}</tbody></table></div>}
    </Card>
  </div>;
}
