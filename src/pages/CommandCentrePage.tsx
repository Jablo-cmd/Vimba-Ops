import {Link} from "react-router-dom";
import {AsyncBoundary,PageHeader,useLoad} from "../components/kit";
import {Card} from "../components/ui";
import {operationalSnapshot} from "../services/enterpriseOperations";
export default function CommandCentrePage(){
  const s=useLoad(()=>operationalSnapshot(),[]);
  return <div className="mx-auto max-w-[1600px] space-y-6"><PageHeader eyebrow="Enterprise operations" title="Command centre" description="Counts are calculated by the database. The risk list is the rules-based score from the Site risk page."/>
    <AsyncBoundary state={s}>{d=><><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">{[["Active sites",d.analytics?.active_sites],["Active employees",d.analytics?.active_employees],["On duty now",d.analytics?.on_duty_today],["Open incidents",d.analytics?.open_incidents],["Compliance exceptions",d.analytics?.compliance_exceptions]].map(([l,v])=><Card key={String(l)} className="p-5"><p className="text-xs font-bold uppercase tracking-wider text-slate-400">{l}</p><p className="mt-1 text-3xl font-bold">{v===undefined?"—":String(v)}</p></Card>)}</div>
      <Card className="p-5"><div className="flex justify-between"><h3 className="font-bold">Highest-scoring sites</h3><Link to="/site-risk" className="text-xs font-bold text-cyan-700">Details →</Link></div><div className="mt-4 space-y-2">{d.risks.slice(0,8).map(r=><div key={r.siteId} className="flex items-center gap-4 rounded-xl border border-slate-100 p-3"><span className="grid size-10 place-items-center rounded-full bg-slate-100 text-xs font-bold">{r.score}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{r.siteName}</p><p className="truncate text-xs text-slate-400">{r.drivers.join(" · ")}</p></div><span className="text-xs font-bold uppercase text-slate-400">{r.level}</span></div>)}</div></Card></>}</AsyncBoundary></div>;
}
