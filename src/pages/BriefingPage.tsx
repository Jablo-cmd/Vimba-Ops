import {useCallback,useEffect,useState} from "react";
import {Check,FileText,Printer,Sparkles,X} from "lucide-react";
import {Button,Card,Empty,Spinner} from "../components/ui";
import ErrorState from "../components/ErrorState";
import SimpleMarkdown from "../components/SimpleMarkdown";
import {CopilotError,REPORT_OPTIONS,decideBriefing,generateBriefing,generateReport,listBriefings,type Briefing,type ReportKind} from "../services/copilot";
import {formatDateTime} from "../lib/date";
import type {Profile} from "../types";

const APPROVERS=["platform_owner","super_administrator","administrator","operations_manager","area_manager"];
const tone={draft:"bg-amber-50 text-amber-700",approved:"bg-emerald-50 text-emerald-700",rejected:"bg-rose-50 text-rose-700"} as const;

export default function BriefingPage({profile,kind="briefing"}:{profile:Profile;kind?:"briefing"|"report"}){
  const isReport=kind==="report";const[reportType,setReportType]=useState<ReportKind>("weekly_operations");const[days,setDays]=useState(7);
  const[items,setItems]=useState<Briefing[]>([]);const[selected,setSelected]=useState<string|null>(null);
  const[loading,setLoading]=useState(true);const[busy,setBusy]=useState(false);const[error,setError]=useState("");
  const canApprove=APPROVERS.includes(profile.role);
  const load=useCallback(async()=>{setLoading(true);setError("");try{const rows=await listBriefings(kind);setItems(rows);setSelected(s=>s??rows[0]?.id??null)}catch(e){setError(e instanceof Error?e.message:"Unable to load briefings.")}finally{setLoading(false)}},[kind]);
  useEffect(()=>{void load()},[load]);
  async function generate(){setBusy(true);setError("");try{const b=isReport?await generateReport(reportType,days):await generateBriefing();setItems(x=>[b,...x]);setSelected(b.id)}catch(e){setError(e instanceof CopilotError?e.message:"Unable to generate the briefing.")}finally{setBusy(false)}}
  async function decide(id:string,status:"approved"|"rejected"){setError("");try{await decideBriefing(id,status);await load()}catch(e){setError(e instanceof Error?e.message:"Unable to update the briefing.")}}
  const current=items.find(i=>i.id===selected)??null;
  return <div className="mx-auto max-w-6xl space-y-6">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><div className="flex items-center gap-2 text-sm font-semibold text-cyan-700"><FileText size={18}/>Command centre</div><h2 className="mt-1 text-3xl font-bold">{isReport?"AI reports":"Daily briefing"}</h2><p className="mt-2 text-sm text-slate-500">{isReport?"AI-written management reports from live data for any period. Drafts must be reviewed and approved by a manager before circulating.":"AI-drafted summary of live operations. Drafts must be reviewed and approved by a manager before they are relied on."}</p></div>
      <div className="flex flex-wrap items-center gap-2">{isReport&&<><select aria-label="Report type" value={reportType} onChange={e=>setReportType(e.target.value as ReportKind)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">{REPORT_OPTIONS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select><select aria-label="Period" value={days} onChange={e=>setDays(Number(e.target.value))} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">{[7,14,30,90].map(d=><option key={d} value={d}>Last {d} days</option>)}</select></>}<Button onClick={()=>void generate()} disabled={busy}><Sparkles size={16}/>{busy?"Generating…":isReport?"Generate report":"Generate today's briefing"}</Button></div></div>
    {error&&<ErrorState message={error}/>}
    {loading?<Card className="grid min-h-48 place-items-center"><Spinner/></Card>:items.length===0?<Card><Empty title={isReport?"No reports yet":"No briefings yet"} description={isReport?"Choose a report type and period, then generate your first report.":"Generate the first briefing to summarise incidents, staffing and compliance."}/></Card>:
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
      <Card className="max-h-[32rem] divide-y overflow-y-auto">{items.map(i=><button key={i.id} type="button" onClick={()=>setSelected(i.id)} className={"block w-full p-4 text-left hover:bg-slate-50 "+(i.id===selected?"bg-cyan-50/60":"")}><p className="text-xs font-semibold text-slate-500">{i.briefing_date}</p><p className="mt-1 line-clamp-2 text-sm font-medium">{i.headline}</p><span className={"mt-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase "+tone[i.status]}>{i.status}</span></button>)}</Card>
      {current&&<Card className="p-6 print:border-0 print:shadow-none"><div className="flex flex-wrap items-start justify-between gap-3"><div><span className={"rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider "+tone[current.status]}>{current.status}</span><h3 className="mt-3 text-xl font-bold">{current.headline}</h3><p className="mt-1 text-xs text-slate-400">{formatDateTime(current.created_at)} · {current.model_provider==="anthropic"?"AI-generated ("+(current.model_name??"")+")":"Rules-based (AI provider not configured)"}{current.approved_at?` · decision ${formatDateTime(current.approved_at)}`:""}</p></div>
        <div className="flex gap-2 print:hidden"><button type="button" onClick={()=>window.print()} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold"><Printer size={14}/>Print</button>
          {canApprove&&current.status==="draft"&&<><Button onClick={()=>void decide(current.id,"approved")} className="!bg-emerald-600"><Check size={14}/>Approve</Button><Button onClick={()=>void decide(current.id,"rejected")} className="bg-white !text-rose-600 ring-1 ring-rose-200"><X size={14}/>Reject</Button></>}</div></div>
        {current.status==="draft"&&<p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">Draft — not yet reviewed by a manager.</p>}
        <div className="mt-4"><SimpleMarkdown text={current.body}/></div></Card>}
    </div>}
  </div>;
}
