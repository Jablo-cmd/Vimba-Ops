import {useCallback,useEffect,useRef,useState} from "react";
import {Download,FileText,Trash2,Upload} from "lucide-react";
import {Button,Card,Empty,Input,Select,Spinner} from "../components/ui";
import ErrorState from "../components/ErrorState";
import {CATEGORIES,deleteDocument,documentUrl,listDocuments,uploadDocument,type DocCategory} from "../services/documents";
import {formatDateTime} from "../lib/date";
import type {Row} from "../services/crud";
import type {Profile} from "../types";

const UPLOADERS=["platform_owner","super_administrator","administrator","operations_manager","area_manager","site_supervisor","hr","compliance"];
const DELETERS=["platform_owner","super_administrator","administrator","hr","compliance"];
const size=(n:unknown)=>{const b=Number(n);return b>=1048576?(b/1048576).toFixed(1)+" MB":Math.max(1,Math.round(b/1024))+" KB"};

export default function DocumentsPage({profile}:{profile:Profile}){
  const[rows,setRows]=useState<Row[]>([]);const[loading,setLoading]=useState(true);const[error,setError]=useState("");const[busy,setBusy]=useState(false);
  const[title,setTitle]=useState("");const[category,setCategory]=useState<DocCategory>("compliance");const fileRef=useRef<HTMLInputElement>(null);
  const canUpload=UPLOADERS.includes(profile.role);const canDelete=DELETERS.includes(profile.role);
  const load=useCallback(async()=>{setLoading(true);setError("");try{setRows(await listDocuments())}catch(e){setError(e instanceof Error?e.message:"Unable to load documents.")}finally{setLoading(false)}},[]);
  useEffect(()=>{void load()},[load]);
  async function submit(e:React.FormEvent){
    e.preventDefault();if(busy)return;const file=fileRef.current?.files?.[0];
    if(!file){setError("Choose a file to upload.");return}
    setBusy(true);setError("");
    try{await uploadDocument(file,title||file.name,category);setTitle("");if(fileRef.current)fileRef.current.value="";await load()}
    catch(err){setError(err instanceof Error?err.message:"Upload failed.")}finally{setBusy(false)}
  }
  async function open(path:string){try{window.open(await documentUrl(path),"_blank","noopener,noreferrer")}catch(e){setError(e instanceof Error?e.message:"Unable to open the document.")}}
  async function remove(r:Row){if(!window.confirm("Delete this document permanently?"))return;try{await deleteDocument(String(r.id),String(r.storage_path));await load()}catch(e){setError(e instanceof Error?e.message:"Unable to delete.")}}
  return <div className="space-y-6">
    <div><p className="text-sm font-semibold text-cyan-700">Governance</p><h2 className="text-3xl font-bold">Documents</h2><p className="mt-2 text-sm text-slate-500">Private, tenant-scoped storage for licences, contracts and evidence. PDF, JPEG, PNG or WebP up to 10 MB. Links expire after one minute.</p></div>
    {canUpload&&<Card className="p-5"><form onSubmit={e=>void submit(e)} className="grid gap-4 sm:grid-cols-[1fr_180px_1fr_auto] sm:items-end">
      <label className="text-xs font-semibold">Title<Input maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} className="mt-2" placeholder="e.g. PSIRA certificate — T. Mokoena"/></label>
      <label className="text-xs font-semibold">Category<Select value={category} onChange={e=>setCategory(e.target.value as DocCategory)} className="mt-2">{CATEGORIES.map(c=><option key={c} value={c}>{c}</option>)}</Select></label>
      <label className="text-xs font-semibold">File<input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="mt-2 block w-full text-sm"/></label>
      <Button type="submit" disabled={busy}><Upload size={16}/>{busy?"Uploading…":"Upload"}</Button></form></Card>}
    {error&&<ErrorState message={error}/>}
    <Card>{loading?<div className="grid min-h-48 place-items-center"><Spinner/></div>:rows.length===0?<Empty title="No documents yet" description={canUpload?"Upload the first document above.":"Documents appear here once uploaded."}/>:
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase"><tr>{["title","category","size","uploaded",""].map(x=><th key={x} className="px-5 py-3">{x}</th>)}</tr></thead>
      <tbody className="divide-y">{rows.map(r=><tr key={String(r.id)}><td className="px-5 py-4 font-medium"><FileText size={14} className="mr-2 inline text-slate-400"/>{String(r.title)}</td><td className="px-5 py-4">{String(r.category)}</td><td className="px-5 py-4">{size(r.size_bytes)}</td><td className="px-5 py-4">{formatDateTime(r.created_at)}</td>
        <td className="px-5 py-4"><div className="flex justify-end gap-1"><button type="button" aria-label="Download" onClick={()=>void open(String(r.storage_path))} className="grid size-8 place-items-center rounded-lg border"><Download size={14}/></button>{canDelete&&<button type="button" aria-label="Delete" onClick={()=>void remove(r)} className="grid size-8 place-items-center rounded-lg border text-rose-600"><Trash2 size={14}/></button>}</div></td></tr>)}</tbody></table></div>}</Card>
  </div>;
}
