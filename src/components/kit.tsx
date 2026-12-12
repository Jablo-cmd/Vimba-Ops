import {useCallback,useEffect,useId,useRef,useState,type FormEvent,type ReactNode} from "react";
import {AlertTriangle,CheckCircle2,X} from "lucide-react";
import {Button,Card,Empty,Spinner} from "./ui";
import ErrorState from "./ErrorState";

export function PageHeader({eyebrow,title,description,actions}:{eyebrow:string;title:string;description?:string;actions?:ReactNode}){
  return <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-semibold text-cyan-700">{eyebrow}</p><h2 className="text-3xl font-bold">{title}</h2>{description&&<p className="mt-2 max-w-3xl text-sm text-slate-500">{description}</p>}</div>{actions&&<div className="flex flex-wrap gap-2">{actions}</div>}</div>;
}

/** Loads data with explicit loading + error state. Errors are surfaced, never swallowed. */
export function useLoad<T>(fn:()=>Promise<T>,deps:unknown[]){
  const[data,setData]=useState<T|null>(null);const[error,setError]=useState("");const[loading,setLoading]=useState(true);
  const run=useCallback(async()=>{setLoading(true);setError("");try{setData(await fn())}catch(e){setError(errorMessage(e))}finally{setLoading(false)}},deps);
  useEffect(()=>{void run()},[run]);
  return{data,error,loading,reload:run};
}
export function errorMessage(e:unknown):string{
  if(e instanceof Error)return cleanDbMessage(e.message);
  if(typeof e==="object"&&e!==null&&"message" in e)return cleanDbMessage(String((e).message));
  return "Something went wrong. Please try again.";
}
/** Turns "ROSTER_OVERLAP: employee already ..." into readable text and hides raw SQL detail. */
export function cleanDbMessage(m:string):string{
  const mapped=m.replace(/^(ROSTER_[A-Z_]+|ATT_[A-Z_]+|PATROL_STATE|INCIDENT_TRANSITION):\s*/,"");
  if(/row-level security|permission denied/i.test(m))return "You do not have permission to perform this action.";
  if(/duplicate key/i.test(m))return "A record with the same unique value already exists.";
  return mapped;
}

export function AsyncBoundary<T>({state,children,emptyTitle,emptyText,isEmpty}:{state:{data:T|null;error:string;loading:boolean;reload:()=>void};children:(d:T)=>ReactNode;emptyTitle?:string;emptyText?:string;isEmpty?:(d:T)=>boolean}){
  if(state.error)return <ErrorState message={state.error} onRetry={()=>void state.reload()}/>;
  if(state.loading&&!state.data)return <div className="grid min-h-40 place-items-center"><Spinner/></div>;
  if(!state.data)return null;
  if(isEmpty?.(state.data))return <Empty title={emptyTitle??"No records"} description={emptyText??"Nothing to show yet."}/>;
  return <>{children(state.data)}</>;
}

export type Column<R>={key:string;label:string;render?:(r:R)=>ReactNode};
export function DataTable<R extends Record<string,unknown>>({rows,columns,rowKey="id"}:{rows:R[];columns:Column<R>[];rowKey?:string}){
  return <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{columns.map(c=><th key={c.key} scope="col" className="whitespace-nowrap px-4 py-3">{c.label}</th>)}</tr></thead>
    <tbody className="divide-y divide-slate-100">{rows.map((r,i)=><tr key={String(r[rowKey]??i)}>{columns.map(c=><td key={c.key} className="whitespace-nowrap px-4 py-3">{c.render?c.render(r):String(r[c.key]??"—")}</td>)}</tr>)}</tbody></table></div>;
}

const tone={ok:"bg-emerald-50 text-emerald-700",warn:"bg-amber-50 text-amber-800",bad:"bg-red-50 text-red-700",info:"bg-cyan-50 text-cyan-800",muted:"bg-slate-100 text-slate-600"} as const;
export function Badge({children,kind="muted"}:{children:ReactNode;kind?:keyof typeof tone}){return <span className={"inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold "+tone[kind]}>{children}</span>}

export function Notice({kind,children,onClose}:{kind:"success"|"error";children:ReactNode;onClose?:()=>void}){
  const Icon=kind==="success"?CheckCircle2:AlertTriangle;
  return <div role={kind==="error"?"alert":"status"} className={"flex items-start gap-3 rounded-xl p-3 text-sm "+(kind==="success"?"bg-emerald-50 text-emerald-800":"bg-red-50 text-red-800")}><Icon size={16} className="mt-0.5 shrink-0"/><span className="flex-1">{children}</span>{onClose&&<button type="button" aria-label="Dismiss" onClick={onClose}><X size={14}/></button>}</div>;
}

export function Field({label,error,children,hint}:{label:string;error?:string|null;children:(id:string)=>ReactNode;hint?:string}){
  const id=useId();
  return <div><label htmlFor={id} className="mb-1 block text-xs font-semibold text-slate-600">{label}</label>{children(id)}{hint&&!error&&<p className="mt-1 text-xs text-slate-400">{hint}</p>}{error&&<p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}</div>;
}

export function Modal({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const prev=document.activeElement as HTMLElement|null;ref.current?.focus();
    const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose()};document.addEventListener("keydown",onKey);
    return()=>{document.removeEventListener("keydown",onKey);prev?.focus()};
  },[onClose]);
  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}>
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl outline-none">
      <div className="mb-4 flex items-center justify-between"><h3 className="text-lg font-bold">{title}</h3><button type="button" aria-label="Close" onClick={onClose}><X size={18}/></button></div>{children}</div></div>;
}

/** Confirmation required before destructive or irreversible actions. */
export function ConfirmDialog({title,message,confirmLabel,onConfirm,onCancel,busy}:{title:string;message:string;confirmLabel:string;onConfirm:()=>void;onCancel:()=>void;busy?:boolean}){
  return <Modal title={title} onClose={onCancel}><p className="text-sm text-slate-600">{message}</p><div className="mt-5 flex justify-end gap-2"><Button onClick={onCancel} className="bg-white !text-slate-800 ring-1 ring-slate-200">Cancel</Button><Button onClick={onConfirm} disabled={busy} className="!bg-red-700 hover:!bg-red-800">{busy?"Working…":confirmLabel}</Button></div></Modal>;
}

/** Form wrapper: prevents double submit, shows a single error line. */
export function Form({onSubmit,submitLabel,children,error}:{onSubmit:()=>Promise<void>;submitLabel:string;children:ReactNode;error?:string|null}){
  const[busy,setBusy]=useState(false);const[err,setErr]=useState("");
  async function submit(e:FormEvent){e.preventDefault();if(busy)return;setBusy(true);setErr("");try{await onSubmit()}catch(x){setErr(errorMessage(x))}finally{setBusy(false)}}
  return <form onSubmit={e=>void submit(e)} className="space-y-3" noValidate>{children}{(err||error)&&<Notice kind="error">{err||error}</Notice>}<div className="flex justify-end"><Button type="submit" disabled={busy}>{busy?"Saving…":submitLabel}</Button></div></form>;
}
export function Section({title,children,actions}:{title:string;children:ReactNode;actions?:ReactNode}){return <Card><div className="flex items-center justify-between border-b border-slate-100 px-5 py-3"><h3 className="font-bold">{title}</h3><div className="flex gap-2">{actions}</div></div>{children}</Card>}
