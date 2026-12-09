import {useMemo,useState} from "react";
import {Banknote,Cable,Cloud,Mail,MapPin,MessageSquare,Search,ShieldAlert,Webhook,Fingerprint} from "lucide-react";
import {Card} from "../components/ui";

type Category="Payroll & HR"|"Messaging"|"Mapping & Tracking"|"Access & Alarms"|"Finance"|"Developer";
type Direction="Inbound"|"Outbound"|"Two-way";
interface Connector{id:string;name:string;category:Category;direction:Direction;description:string;icon:typeof Cable}

export const CONNECTORS:Connector[]=[
  {id:"payroll",name:"Payroll export",category:"Payroll & HR",direction:"Outbound",description:"Export approved attendance and shift hours to your payroll provider.",icon:Banknote},
  {id:"hr",name:"HR system sync",category:"Payroll & HR",direction:"Two-way",description:"Keep employee records, roles and leave balances aligned with your HR system.",icon:Fingerprint},
  {id:"email",name:"Email notifications",category:"Messaging",direction:"Outbound",description:"Send incident alerts and scheduled reports by email.",icon:Mail},
  {id:"sms",name:"SMS & WhatsApp",category:"Messaging",direction:"Outbound",description:"Dispatch urgent alerts and shift reminders to guards and supervisors.",icon:MessageSquare},
  {id:"gps",name:"GPS & vehicle tracking",category:"Mapping & Tracking",direction:"Inbound",description:"Ingest patrol vehicle and device locations into the operations map.",icon:MapPin},
  {id:"alarms",name:"Alarm monitoring",category:"Access & Alarms",direction:"Inbound",description:"Receive alarm and panic events from monitoring platforms as incidents.",icon:ShieldAlert},
  {id:"accounting",name:"Accounting",category:"Finance",direction:"Outbound",description:"Push invoices and SLA-based charges to your accounting package.",icon:Cloud},
  {id:"webhooks",name:"Outbound webhooks",category:"Developer",direction:"Outbound",description:"Deliver signed domain events to any HTTPS endpoint you control.",icon:Webhook},
];

const CATEGORIES:("All"|Category)[]=["All","Payroll & HR","Messaging","Mapping & Tracking","Access & Alarms","Finance","Developer"];

export default function ConnectorsPage(){
  const[query,setQuery]=useState("");const[category,setCategory]=useState<"All"|Category>("All");
  const visible=useMemo(()=>CONNECTORS.filter(c=>(category==="All"||c.category===category)&&(c.name+" "+c.description).toLowerCase().includes(query.trim().toLowerCase())),[query,category]);
  return <div className="mx-auto max-w-[1600px] space-y-6">
    <div><div className="flex items-center gap-2 text-sm font-semibold text-cyan-700"><Cable size={18}/>Integration Platform</div><h2 className="mt-1 text-3xl font-bold">Connectors</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">Provider-neutral connectors for moving operational data in and out of Vimba Ops. Connectors are listed as available until their credentials and tenant-scoped persistence are provisioned.</p></div>
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <label className="relative sm:w-80"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input aria-label="Search connectors" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search connectors" className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm"/></label>
      <div className="flex flex-wrap gap-2">{CATEGORIES.map(c=><button key={c} type="button" onClick={()=>setCategory(c)} aria-pressed={category===c} className={"rounded-full border px-3 py-1.5 text-xs font-semibold "+(category===c?"border-cyan-600 bg-cyan-600 text-white":"border-slate-200 bg-white text-slate-600")}>{c}</button>)}</div>
    </div>
    {visible.length===0?<Card className="p-8 text-center text-sm text-slate-500">No connectors match your search.</Card>:
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{visible.map(c=>{const Icon=c.icon;return <Card key={c.id} className="flex flex-col p-5">
      <div className="flex items-start justify-between"><span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-50 text-cyan-700"><Icon size={20}/></span><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-500">Not connected</span></div>
      <h3 className="mt-4 font-bold">{c.name}</h3><p className="mt-1 flex-1 text-sm leading-6 text-slate-500">{c.description}</p>
      <div className="mt-4 flex items-center justify-between text-xs text-slate-400"><span>{c.category}</span><span>{c.direction}</span></div>
    </Card>})}</div>}
  </div>;
}
