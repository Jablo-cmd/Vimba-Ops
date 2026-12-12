import {useMemo} from "react";
import ResourceManager,{type ResourceConfig} from "../components/ResourceManager";
import {roleLabels,ROLES,type Role} from "../lib/roles";
import type {Profile} from "../types";

const PLATFORM:Role[]=["platform_owner","super_administrator"];

/** Roles the signed-in user may grant. The database enforces the same rule; this only shapes the form. */
export function grantableRoles(role:Role):Role[]{
  if(PLATFORM.includes(role))return [...ROLES];
  return ROLES.filter(r=>!PLATFORM.includes(r));
}

export default function UsersPage({profile}:{profile:Profile}){
  const config=useMemo<ResourceConfig>(()=>({
    eyebrow:"Administration",title:"Users & access",
    description:"Activate new sign-ups, assign roles and link logins to employee records. New accounts start as pending guards with no access until activated here.",
    table:"profiles",select:"id,user_id,full_name,role,status,tenant_id,employee_id,created_at",
    columns:[{key:"full_name",label:"Name"},{key:"role",label:"Role",kind:"badge"},{key:"status",label:"Status",kind:"badge"},{key:"employee_id",label:"Employee",lookup:"x"},{key:"created_at",label:"Created",kind:"datetime"}],
    fields:[
      {name:"full_name",label:"Full name",required:true},
      {name:"role",label:"Role",type:"select",options:grantableRoles(profile.role),required:true},
      {name:"status",label:"Status",type:"select",options:["pending","active","inactive","suspended","archived"],required:true},
      {name:"employee_id",label:"Linked employee (required for guards)",type:"lookup",lookup:{table:"employees",label:"full_name"}},
      ...(PLATFORM.includes(profile.role)?[{name:"tenant_id",label:"Tenant",type:"lookup" as const,lookup:{table:"tenants",label:"name"},required:true}]:[]),
    ],
    writeRoles:["platform_owner","super_administrator","administrator","hr"],allowCreate:false,allowDelete:false,
  }),[profile.role]);
  return <><ResourceManager config={config} role={profile.role}/><p className="mt-4 text-xs text-slate-400">Role names: {Object.values(roleLabels).join(", ")}. Platform owner and super administrator can only be granted by a platform owner or super administrator.</p></>;
}
