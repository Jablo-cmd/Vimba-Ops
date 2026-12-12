import {AsyncBoundary,DataTable,PageHeader,Section,useLoad} from "../components/kit";
import {useLookups} from "../components/lookups";
import {listAudit} from "../services/operations";
export default function AuditPage(){
  const a=useLoad(()=>listAudit(300),[]);const look=useLookups();
  return <div className="space-y-6"><PageHeader eyebrow="Security" title="Audit log" description="Append-only: rows cannot be changed or deleted by any application role. Showing the latest 300 events; the database holds the full history."/>
    <Section title="Events"><AsyncBoundary state={a} isEmpty={d=>d.length===0} emptyTitle="No events recorded">{d=><DataTable rows={d as unknown as Record<string,unknown>[]} columns={[{key:"created_at",label:"When",render:r=>new Date(String(r.created_at)).toLocaleString()},{key:"actor_user_id",label:"Actor",render:r=>r.actor_user_id?look.data?.users.get(String(r.actor_user_id))??String(r.actor_user_id).slice(0,8):"system"},{key:"actor_role",label:"Role"},{key:"action",label:"Action"},{key:"entity_type",label:"Entity"}]}/>}</AsyncBoundary></Section></div>;
}
