import {Activity,AlertTriangle,Building2,CheckCircle2,Clock3,Footprints,Users} from "lucide-react";
import {Link} from "react-router-dom";
import {Card,Spinner} from "../components/ui";
import ErrorState from "../components/ErrorState";
import {canAccessPath} from "../lib/roles";
import {getAnalytics} from "../services/operations";
import {useLoad} from "../components/kit";
import type {Profile} from "../types";

/** KPIs come from v_operational_analytics: computed in the database, tenant-scoped by RLS, no client-side sampling or truncation. */
export default function Dashboard({profile}:{profile:Profile}){
  const a=useLoad(getAnalytics,[]);const m=a.data;
  const cards=[["Active sites",m?.active_sites,Building2,"Operational sites"],["Active employees",m?.active_employees,Users,"Employment status active"],["On duty now",m?.on_duty_today,Clock3,"Open clock-ins, server-recorded"],["Open incidents",m?.open_incidents,AlertTriangle,"Not yet resolved or closed"],["Compliance exceptions",m?.compliance_exceptions,CheckCircle2,"Expired or past warning window"],["Attendance exceptions",m?.attendance_exceptions,Clock3,"Missed or late in the last 24h"],["Patrols completed (24h)",m?.patrols_completed_24h,Footprints,"Closed runs, incl. with exceptions"]] as const;
  const priorities=[{path:"/attendance",label:"Late or missing attendance"},{path:"/incidents",label:"Open incidents and OB entries"},{path:"/compliance",label:"Expiring compliance records"},{path:"/roster",label:"Staffing and roster exceptions"},{path:"/patrols",label:"Patrol exceptions"}].filter(x=>canAccessPath(profile.role,x.path));
  const clientUser=profile.role==="client_administrator"||profile.role==="client_user";
  return <div className="mx-auto max-w-[1500px] space-y-6"><div><p className="text-sm font-semibold text-cyan-700">Live operational view</p><h2 className="mt-1 text-3xl font-bold tracking-tight">Command centre</h2><p className="mt-2 text-sm text-slate-500">Every figure is calculated by the database from tenant-scoped records. Nothing is estimated or sampled.</p></div>
    {a.error&&<ErrorState message={a.error} onRetry={()=>void a.reload()}/>}
    {clientUser&&<Card className="p-5 text-sm">Your portal shows the sites, incidents and patrol results for your organisation. <Link className="font-semibold text-cyan-700" to="/client-portal">Open client portal →</Link></Card>}
    {!clientUser&&<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cards.map(([label,value,Icon,note])=><Card key={label} className="p-5"><div className="flex items-start justify-between"><div className="grid size-10 place-items-center rounded-xl bg-slate-100"><Icon size={18}/></div><Activity size={16} className="text-slate-300"/></div><p className="mt-5 text-xs font-bold uppercase tracking-[.14em] text-slate-400">{label}</p><p className="mt-1 text-3xl font-bold">{a.loading?<Spinner/>:m?String(value):"—"}</p><p className="mt-2 text-xs text-slate-400">{note}</p></Card>)}</div>}
    <Card><div className="border-b border-slate-100 p-5"><h3 className="font-bold">Operational priorities</h3></div><div className="grid gap-2 p-5 sm:grid-cols-2">{priorities.map(({path,label})=><Link key={path} to={path} className="rounded-xl border border-slate-200 p-4 text-sm font-medium hover:bg-slate-50">{label}<span className="float-right text-cyan-700">Open →</span></Link>)}</div></Card></div>;
}
