import {useCallback,useEffect,useState} from "react";
import {Activity,BarChart3,BriefcaseBusiness,CloudCog,Database,FileText,GitBranch,LockKeyhole,Network,RefreshCw,Users,Workflow} from "lucide-react";
import {Card,Button,Spinner} from "../components/ui";
import ErrorState from "../components/ErrorState";
import {derivePlatformSignals,moduleReadiness,platformSnapshot,PLATFORM_MODULES,type PlatformModule,type PlatformSnapshot} from "../services/enterprisePlatform";

const ICONS:Record<PlatformModule,typeof Activity>={
  "digital-twin":Network,"workforce-intelligence":Users,"intelligent-rostering":Workflow,
  "case-management":BriefcaseBusiness,"sop-workflows":GitBranch,"financial-intelligence":BarChart3,
  "audit-security":LockKeyhole,"automated-reporting":FileText,"integrations":CloudCog,
  "api-platform":Database,"marketplace":CloudCog,"benchmarking":Activity,
};

function ModuleView({module,snapshot}:{module:PlatformModule;snapshot:PlatformSnapshot}) {
  const signal=derivePlatformSignals(snapshot);
  const readiness=moduleReadiness(module);
  const Icon=ICONS[module];
  const cards:[string,number|null][]=[["Active sites",signal.activeSites],["Active employees",signal.activeEmployees],["On duty now",signal.onDuty],["Open incidents",signal.openIncidents],["Compliance exceptions",signal.complianceExceptions],["Attendance exceptions",signal.attendanceExceptions],["Understaffed future shifts",signal.understaffedFutureShifts]];
  return <div className="space-y-6">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div><div className="flex items-center gap-2 text-sm font-semibold text-cyan-700"><Icon size={18}/>{PLATFORM_MODULES[module].label}</div><h2 className="mt-1 text-3xl font-bold">{PLATFORM_MODULES[module].label}</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">{PLATFORM_MODULES[module].description}</p></div>
      <span className={"rounded-full px-3 py-1 text-xs font-bold "+(readiness.status==="counts"?"bg-slate-100 text-slate-700":"bg-amber-50 text-amber-700")}>{readiness.status==="counts"?"Counts only":"Not yet built"}</span>
    </div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cards.map(([label,value])=><Card key={String(label)} className="p-5"><p className="text-xs font-bold uppercase tracking-wider text-slate-400">{label}</p><p className="mt-2 text-3xl font-bold">{value??"—"}</p></Card>)}</div>
    <Card className="p-5"><h3 className="font-bold">What exists today</h3><p className="mt-2 text-sm leading-6 text-slate-600">{readiness.summary}</p><p className="mt-2 text-xs text-slate-400">Figures above are exact database counts for your organisation. They are not forecasts, scores or recommendations.</p></Card>
  </div>;
}

export default function EnterprisePlatformPage({module}:{module:PlatformModule}) {
  const[snapshot,setSnapshot]=useState<PlatformSnapshot|null>(null); const[loading,setLoading]=useState(true); const[error,setError]=useState("");
  const load=useCallback(async()=>{setLoading(true);setError("");try{setSnapshot(await platformSnapshot())}catch(e){setError(e instanceof Error?e.message:"Unable to load enterprise module.")}finally{setLoading(false)}},[]);
  useEffect(()=>{void load()},[load]);
  if(loading)return <div className="grid min-h-64 place-items-center"><Spinner/></div>;
  if(error)return <ErrorState message={error} onRetry={()=>void load()}/>;
  return <div className="mx-auto max-w-[1600px]"><div className="mb-4 flex justify-end"><Button onClick={()=>void load()} className="bg-white !text-slate-700 border border-slate-200"><RefreshCw size={16}/>Refresh</Button></div><ModuleView module={module} snapshot={snapshot!}/></div>;
}
