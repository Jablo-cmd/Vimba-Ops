import {useState} from "react";
import {Select} from "../components/ui";
import {AsyncBoundary,Badge,DataTable,Field,Form,Modal,Notice,PageHeader,Section,useLoad} from "../components/kit";
import {useLookups} from "../components/lookups";
import {ROLES,roleLabels,type Role} from "../lib/roles";
import type {Profile} from "../types";
import {adminUpdateProfile,listUsers,type UserRow} from "../services/operations";

const PLATFORM:Role[]=["platform_owner","super_administrator"];
const HR_ROLES:Role[]=["guard","site_supervisor","compliance","finance","client_user"];
const STATUSES=["active","inactive","suspended"];

/** The list of assignable roles mirrors private.can_assign_role(); the database is the real gate and rejects anything else. */
export default function UsersPage({profile}:{profile:Profile}){
  const users=useLoad(listUsers,[]);const look=useLookups();const[edit,setEdit]=useState<UserRow|null>(null);const[msg,setMsg]=useState("");
  const assignable=ROLES.filter(r=>profile.role==="hr"?HR_ROLES.includes(r):!PLATFORM.includes(r));
  return <div className="space-y-6"><PageHeader eyebrow="Administration" title="Users & roles" description="Role and status changes are applied by a database function that re-checks your authority, blocks changes to your own account, and is recorded in the audit log. New sign-ups appear here only after a platform operator has attached them to your organisation."/>
    {msg&&<Notice kind="success" onClose={()=>setMsg("")}>{msg}</Notice>}
    <Section title="Accounts"><AsyncBoundary state={users} isEmpty={d=>d.length===0} emptyTitle="No users">{d=><DataTable rows={d as unknown as Record<string,unknown>[]} rowKey="user_id" columns={[{key:"full_name",label:"Name"},{key:"role",label:"Role",render:r=>roleLabels[r.role as Role]},{key:"status",label:"Status",render:r=><Badge kind={r.status==="active"?"ok":r.status==="pending"?"warn":"muted"}>{String(r.status)}</Badge>},
      {key:"employee_id",label:"Employee",render:r=>r.employee_id?look.data?.employees.get(String(r.employee_id))??"linked":"—"},
      {key:"_a",label:"",render:r=>r.user_id===profile.user_id?<span className="text-xs text-slate-400">You</span>:<button type="button" className="text-xs font-semibold text-cyan-700" onClick={()=>setEdit(r as unknown as UserRow)}>Change</button>}]}/>}</AsyncBoundary></Section>
    {edit&&<Editor user={edit} roles={assignable} employees={look.data?.employees??new Map()} onClose={()=>setEdit(null)} onDone={async()=>{setEdit(null);setMsg("Account updated and audited.");await users.reload()}}/>}</div>;
}
function Editor({user,roles,employees,onClose,onDone}:{user:UserRow;roles:readonly Role[];employees:Map<string,string>;onClose:()=>void;onDone:()=>Promise<void>}){
  const[role,setRole]=useState(user.role);const[status,setStatus]=useState(user.status);const[emp,setEmp]=useState(user.employee_id??"");
  return <Modal title={`Change ${user.full_name||"account"}`} onClose={onClose}><Form submitLabel="Save" onSubmit={async()=>{
    await adminUpdateProfile(user.user_id,{role:role!==user.role?role:undefined,status:status!==user.status?status:undefined,employeeId:emp!==(user.employee_id??"")?(emp||null):undefined});await onDone()}}>
    <Field label="Role">{id=><Select id={id} value={role} onChange={e=>setRole(e.target.value)}>{!roles.includes(user.role as Role)&&<option value={user.role}>{roleLabels[user.role as Role]} (cannot be changed by you)</option>}{roles.map(r=><option key={r} value={r}>{roleLabels[r]}</option>)}</Select>}</Field>
    <Field label="Status">{id=><Select id={id} value={status} onChange={e=>setStatus(e.target.value)}>{STATUSES.map(s=><option key={s}>{s}</option>)}</Select>}</Field>
    <Field label="Linked employee" hint="Guards need an employee record to clock in.">{id=><Select id={id} value={emp} onChange={e=>setEmp(e.target.value)}><option value="">None</option>{[...employees].map(([k,n])=><option key={k} value={k}>{n}</option>)}</Select>}</Field></Form></Modal>;
}
