import {AsyncBoundary,PageHeader,useLoad} from "../components/kit";
import {Card} from "../components/ui";
import {operationalSnapshot,RISK_WINDOW_DAYS} from "../services/enterpriseOperations";
const tone={critical:"bg-red-100 text-red-700",high:"bg-orange-100 text-orange-700",medium:"bg-amber-100 text-amber-700",low:"bg-cyan-50 text-cyan-700"} as const;
export default function SiteRiskPage(){
  const s=useLoad(()=>operationalSnapshot(),[]);
  return <div className="space-y-6"><PageHeader eyebrow="Prioritisation aid" title="Site risk" description={`A transparent rules-based score from the last ${RISK_WINDOW_DAYS} days of incidents (weighted by severity, open ones count more), mandatory compliance gaps, and sites with no assigned staff. It is not a statistical model, has no confidence value, and must not be used for disciplinary or access decisions.`}/>
    <AsyncBoundary state={s} isEmpty={d=>d.risks.length===0} emptyTitle="No active sites">{d=><><p className="text-xs text-slate-500">Window: {new Date(d.window.start).toLocaleDateString()} – {new Date(d.window.end).toLocaleDateString()}</p><div className="grid gap-4 lg:grid-cols-2">{d.risks.map(r=><Card key={r.siteId} className="p-5"><div className="flex items-center gap-4"><div className={`grid size-14 place-items-center rounded-2xl text-lg font-bold ${tone[r.level]}`}>{r.score}</div><div><h3 className="font-bold">{r.siteName}</h3><p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{r.level}</p></div></div><ul className="mt-4 space-y-1 text-sm text-slate-600">{r.drivers.map(x=><li key={x}>• {x}</li>)}</ul></Card>)}</div></>}</AsyncBoundary></div>;
}
