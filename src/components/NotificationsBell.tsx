import {useCallback,useEffect,useState} from "react";
import {Bell} from "lucide-react";
import {Link} from "react-router-dom";
import {errorMessage} from "./kit";
import {listNotifications,markAllRead,markRead,unreadCount,type Notification} from "../services/operations";

const route=(n:Notification)=>n.entity_type==="incident"?"/incidents":n.entity_type==="shift"?"/roster":n.entity_type==="patrol_run"?"/patrols":n.entity_type==="compliance_item"?"/compliance":n.entity_type==="leave_request"?"/leave":null;

export default function NotificationsBell(){
  const[count,setCount]=useState(0);const[open,setOpen]=useState(false);const[items,setItems]=useState<Notification[]>([]);const[err,setErr]=useState("");
  const refreshCount=useCallback(async()=>{try{setCount(await unreadCount());setErr("")}catch(e){setErr(errorMessage(e))}},[]);
  const refreshList=useCallback(async()=>{try{setItems(await listNotifications(30))}catch(e){setErr(errorMessage(e))}},[]);
  useEffect(()=>{void refreshCount();const t=setInterval(()=>void refreshCount(),60_000);return()=>clearInterval(t)},[refreshCount]);
  useEffect(()=>{if(open)void refreshList()},[open,refreshList]);
  async function read(n:Notification){try{if(!n.read_at)await markRead(n.id);await Promise.all([refreshCount(),refreshList()])}catch(e){setErr(errorMessage(e))}}
  async function readAll(){try{await markAllRead();await Promise.all([refreshCount(),refreshList()])}catch(e){setErr(errorMessage(e))}}
  return <div className="relative"><button type="button" aria-label={`Notifications${count?`, ${count} unread`:""}`} aria-expanded={open} onClick={()=>setOpen(o=>!o)} className="relative grid size-10 place-items-center rounded-xl border border-slate-200"><Bell size={17}/>{count>0&&<span className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{count>99?"99+":count}</span>}</button>
    {open&&<div role="dialog" aria-label="Notifications" className="absolute right-0 z-30 mt-2 w-80 max-w-[90vw] rounded-2xl border border-slate-200 bg-white shadow-xl"><div className="flex items-center justify-between border-b border-slate-100 p-3"><b className="text-sm">Notifications</b><button type="button" className="text-xs font-semibold text-cyan-700 disabled:opacity-40" disabled={count===0} onClick={()=>void readAll()}>Mark all read</button></div>
      {err&&<p role="alert" className="p-3 text-xs text-red-700">{err}</p>}
      <ul className="max-h-96 overflow-y-auto">{items.length===0&&!err&&<li className="p-4 text-sm text-slate-500">You're all caught up.</li>}{items.map(n=>{const to=route(n);return <li key={n.id} className={`border-b border-slate-50 p-3 text-sm ${n.read_at?"opacity-60":""}`}><p className="font-semibold">{n.title}</p><p className="text-slate-600">{n.message}</p><div className="mt-1 flex gap-3 text-xs"><span className="text-slate-400">{new Date(n.created_at).toLocaleString()}</span>{to&&<Link className="font-semibold text-cyan-700" to={to} onClick={()=>{setOpen(false);void read(n)}}>Open</Link>}{!n.read_at&&<button type="button" className="font-semibold text-slate-500" onClick={()=>void read(n)}>Mark read</button>}</div></li>})}</ul></div>}</div>;
}
