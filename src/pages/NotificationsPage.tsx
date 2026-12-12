import {useCallback,useEffect,useState} from "react";
import {CheckCheck} from "lucide-react";
import {Button,Card,Empty,Spinner} from "../components/ui";
import ErrorState from "../components/ErrorState";
import {listNotifications,markAllRead,markRead} from "../services/workflows";
import {formatDateTime} from "../lib/date";
import type {Row} from "../services/crud";

export default function NotificationsPage(){
  const[rows,setRows]=useState<Row[]>([]);const[loading,setLoading]=useState(true);const[error,setError]=useState("");
  const load=useCallback(async()=>{setLoading(true);setError("");try{setRows(await listNotifications())}catch{setError("Unable to load notifications.")}finally{setLoading(false)}},[]);
  useEffect(()=>{void load()},[load]);
  async function read(id:string){try{await markRead(id);await load()}catch{setError("Unable to update notification.")}}
  async function all(){try{await markAllRead();await load()}catch{setError("Unable to update notifications.")}}
  return <div className="space-y-6">
    <div className="flex items-end justify-between"><div><p className="text-sm font-semibold text-cyan-700">Alerts</p><h2 className="text-3xl font-bold">Notifications</h2></div><Button onClick={()=>void all()} disabled={!rows.some(r=>!r.read_at)} className="!bg-white !text-slate-800 ring-1 ring-slate-200 hover:!bg-slate-50"><CheckCheck size={16}/>Mark all read</Button></div>
    <Card>{error?<ErrorState message={error} onRetry={()=>void load()}/>:loading?<div className="grid min-h-48 place-items-center"><Spinner/></div>:rows.length===0?<Empty title="You're all caught up" description="Incident escalations, leave decisions and roster changes appear here."/>:
      <ul className="divide-y">{rows.map(r=><li key={String(r.id)} className="flex items-start justify-between gap-4 p-5"><div><p className={"text-sm "+(r.read_at?"text-slate-500":"font-semibold")}>{String(r.title)}</p><p className="mt-1 text-sm text-slate-500">{String(r.message)}</p><p className="mt-1 text-xs text-slate-400">{formatDateTime(r.created_at)}</p></div>{!r.read_at&&<button type="button" onClick={()=>void read(String(r.id))} className="shrink-0 text-xs font-semibold text-cyan-700">Mark read</button>}</li>)}</ul>}
    </Card>
  </div>;
}
