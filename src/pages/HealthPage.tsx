import {useCallback,useEffect,useState} from "react";
import {Activity,RefreshCw} from "lucide-react";
import {Button,Card,Empty,Spinner} from "../components/ui";
import ErrorState from "../components/ErrorState";
import {overallStatus,runHealthCheck,type HealthReport} from "../services/health";
import {formatDateTime} from "../lib/date";

const tone={ok:"bg-emerald-50 text-emerald-700",warn:"bg-amber-50 text-amber-700",fail:"bg-rose-50 text-rose-700"} as const;
const label={ok:"Healthy",warn:"Needs attention",fail:"Degraded"} as const;

export default function HealthPage(){
  const[report,setReport]=useState<HealthReport|null>(null);const[error,setError]=useState("");const[loading,setLoading]=useState(true);
  const load=useCallback(async()=>{setLoading(true);setError("");try{setReport(await runHealthCheck())}catch(e){setError(e instanceof Error?e.message:"Health check failed.")}finally{setLoading(false)}},[]);
  useEffect(()=>{void load()},[load]);
  const status=report?overallStatus(report):null;
  const tiles:[string,string|number][]=report?[["Database latency",report.dbLatencyMs+" ms"],["Client errors (24h)",report.errors24h],["AI failures (7d)",report.aiFailures7d],["Pending sign-ups",report.pendingUsers],["Expired compliance",report.expiredCompliance]]:[];
  return <div className="space-y-6">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><div className="flex items-center gap-2 text-sm font-semibold text-cyan-700"><Activity size={18}/>Administration</div><h2 className="text-3xl font-bold">System health</h2><p className="mt-2 text-sm text-slate-500">Live checks of the database connection, application errors and background AI jobs.</p></div>
      <Button onClick={()=>void load()} disabled={loading} className="!bg-white !text-slate-800 ring-1 ring-slate-200 hover:!bg-slate-50"><RefreshCw size={16}/>Run check</Button></div>
    {error&&<ErrorState message={error} onRetry={()=>void load()}/>}
    {loading&&!report?<Card className="grid min-h-48 place-items-center"><Spinner/></Card>:report&&status&&<>
      <Card className="flex items-center gap-4 p-5"><span className={"rounded-full px-3 py-1.5 text-xs font-bold uppercase tracking-wider "+tone[status]}>{label[status]}</span><span className="text-xs text-slate-400">Checked {formatDateTime(report.checkedAt)}</span></Card>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{tiles.map(([k,v])=><Card key={k} className="p-4"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{k}</p><p className="mt-1 text-2xl font-bold">{v}</p></Card>)}</div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card><div className="border-b border-slate-100 p-5 font-bold">Recent application errors</div>{report.recentErrors.length===0?<Empty title="No errors recorded" description="Browser errors from signed-in users appear here."/>:<ul className="divide-y text-sm">{report.recentErrors.map(r=><li key={String(r.id)} className="p-4"><p className="font-medium">{String(r.message)}</p><p className="mt-1 text-xs text-slate-400">{String(r.url??"")} · {formatDateTime(r.created_at)}</p></li>)}</ul>}</Card>
        <Card><div className="border-b border-slate-100 p-5 font-bold">Recent audit events</div>{report.recentAudit.length===0?<Empty title="No audit events" description="Data changes are recorded automatically."/>:<ul className="divide-y text-sm">{report.recentAudit.map(r=><li key={String(r.id)} className="flex justify-between p-4"><span>{String(r.action)} · {String(r.entity_type)}</span><span className="text-xs text-slate-400">{formatDateTime(r.created_at)}</span></li>)}</ul>}</Card>
      </div></>}
  </div>;
}
