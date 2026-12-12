import {Building2,FileText,Footprints} from "lucide-react";
import {Card} from "../components/ui";
import {AsyncBoundary,Badge,DataTable,PageHeader,Section,useLoad} from "../components/kit";
import {listIncidents,listRuns,listSites} from "../services/operations";

/** Everything here is fetched through the same RLS-protected tables; a client user can only receive rows for their own client. */
export default function ClientPortalPage(){
  const sites=useLoad(listSites,[]);const inc=useLoad(()=>listIncidents(),[]);const runs=useLoad(()=>listRuns(200),[]);
  const open=(inc.data??[]).filter(i=>!["resolved","closed"].includes(i.status)).length;
  return <div className="space-y-6"><PageHeader eyebrow="Client experience" title="Client portal" description="Authorised sites, incidents and patrol results for your organisation. Visibility is enforced by the database, not by this page."/>
    <div className="grid gap-4 sm:grid-cols-3">{[["Your sites",sites.data?.length,Building2],["Open incidents",inc.data?open:undefined,FileText],["Patrols (recent)",runs.data?.length,Footprints]].map(([l,n,I])=>{const Icon=I as typeof Building2;return <Card key={String(l)} className="p-5"><Icon className="text-cyan-700"/><p className="mt-4 text-xs text-slate-400">{String(l)}</p><p className="text-3xl font-bold">{n===undefined?"—":String(n)}</p></Card>})}</div>
    <Section title="Sites"><AsyncBoundary state={sites} isEmpty={d=>d.length===0} emptyTitle="No sites linked to your account" emptyText="Contact your service provider if this looks wrong.">{d=><DataTable rows={d} columns={[{key:"name",label:"Site"},{key:"city",label:"City"},{key:"status",label:"Status",render:r=><Badge kind={r.status==="active"?"ok":"muted"}>{String(r.status)}</Badge>}]}/>}</AsyncBoundary></Section>
    <Section title="Incidents"><AsyncBoundary state={inc} isEmpty={d=>d.length===0} emptyTitle="No incidents recorded">{d=><DataTable rows={d.slice(0,100)} columns={[{key:"reference_no",label:"Ref"},{key:"title",label:"Title"},{key:"severity",label:"Severity"},{key:"status",label:"Status"},{key:"occurred_at",label:"Occurred",render:r=>new Date(String(r.occurred_at)).toLocaleString()}]}/>}</AsyncBoundary></Section>
    <Section title="Patrol results"><AsyncBoundary state={runs} isEmpty={d=>d.length===0} emptyTitle="No patrols recorded">{d=><DataTable rows={d} columns={[{key:"scheduled_for",label:"Scheduled",render:r=>r.scheduled_for?new Date(String(r.scheduled_for)).toLocaleString():"—"},{key:"status",label:"Status",render:r=>String(r.status).replaceAll("_"," ")},{key:"missed_checkpoints",label:"Missed checkpoints"}]}/>}</AsyncBoundary></Section></div>;
}
