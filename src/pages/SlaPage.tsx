import {AsyncBoundary,PageHeader,useLoad} from "../components/kit";
import {Card} from "../components/ui";
import {slaSummary} from "../services/enterpriseOperations";
export default function SlaPage(){
  const s=useLoad(slaSummary,[]);
  return <div className="space-y-6"><PageHeader eyebrow="Service assurance" title="SLA performance" description="Incidents are measured against the response and resolution targets on the active contract of their site (set under Contracts). Incidents at sites with no contract target are counted separately as 'no target' and are never reported as met."/>
    <AsyncBoundary state={s} isEmpty={d=>d.total===0} emptyTitle="No incidents to measure">{d=><div className="grid gap-4 md:grid-cols-2">{([["Response",d.response],["Resolution",d.resolution]] as const).map(([l,t])=><Card key={l} className="p-5"><h3 className="font-bold">{l} target</h3><dl className="mt-3 grid grid-cols-3 gap-2 text-center"><div><dt className="text-xs text-slate-400">Met</dt><dd className="text-2xl font-bold text-emerald-700">{t.met}</dd></div><div><dt className="text-xs text-slate-400">Breached</dt><dd className="text-2xl font-bold text-red-700">{t.breached}</dd></div><div><dt className="text-xs text-slate-400">No target</dt><dd className="text-2xl font-bold text-slate-500">{t.noTarget}</dd></div></dl></Card>)}</div>}</AsyncBoundary></div>;
}
