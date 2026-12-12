import {Link} from "react-router-dom";
import {AsyncBoundary,PageHeader,useLoad} from "../components/kit";
import {Card} from "../components/ui";
import {operationalSnapshot} from "../services/enterpriseOperations";
export default function FieldOperationsPage(){
  const s=useLoad(()=>operationalSnapshot(),[]);
  return <div className="space-y-6"><PageHeader eyebrow="Field operations" title="Field workspace" description="Guards record attendance and patrol scans from the Attendance and Patrols pages."/>
    <AsyncBoundary state={s}>{d=><div className="grid gap-4 md:grid-cols-3"><Card className="p-5"><p className="text-xs font-bold uppercase text-slate-400">Patrol routes</p><p className="mt-2 text-3xl font-bold">{d.routes}</p></Card><Card className="p-5"><p className="text-xs font-bold uppercase text-slate-400">On duty now</p><p className="mt-2 text-3xl font-bold">{d.analytics?.on_duty_today??"—"}</p></Card><Card className="p-5"><p className="text-xs font-bold uppercase text-slate-400">Patrols completed (24h)</p><p className="mt-2 text-3xl font-bold">{d.analytics?.patrols_completed_24h??"—"}</p></Card></div>}</AsyncBoundary>
    <Card className="p-5"><p className="text-sm leading-6 text-slate-600"><b>Limits to know about.</b> Location comes from the guard's device and is recorded as device-reported, not independently verified. Patrol scans queue on the device when offline and sync when the connection returns; rejected scans stay visible to the guard. Photo evidence is captured via the file picker; QR codes are scanned with the camera where the browser supports it (otherwise typed or pasted). <Link className="font-semibold text-cyan-700" to="/patrols">Go to Patrols →</Link></p></Card></div>;
}
