import {requireSupabase} from "../lib/supabase";
import {getMyProfile} from "./api";

export type Row=Record<string,unknown>;
export type LookupOption={value:string;label:string};

const TABLE_RE=/^[a-z_]+$/;
function assertTable(table:string){if(!TABLE_RE.test(table))throw new Error("Invalid table.");}

export async function listAll(table:string,select:string,orderBy="created_at",ascending=false,limit=500):Promise<Row[]>{
  assertTable(table);
  const{data,error}=await requireSupabase().from(table).select(select).order(orderBy,{ascending}).limit(limit);
  if(error)throw error;
  return (data??[]) as unknown as Row[];
}

export async function insertRow(table:string,values:Row):Promise<Row>{
  assertTable(table);
  const profile=await getMyProfile();
  if(!profile?.tenant_id)throw new Error("Your account is not linked to a tenant.");
  const res=await requireSupabase().from(table).insert({...values,tenant_id:profile.tenant_id}).select().single();
  if(res.error)throw res.error;
  return res.data as Row;
}

export async function updateRow(table:string,id:string,values:Row):Promise<Row>{
  assertTable(table);
  const res=await requireSupabase().from(table).update(values).eq("id",id).select().single();
  if(res.error)throw res.error;
  return res.data as Row;
}

export async function deleteRow(table:string,id:string):Promise<void>{
  assertTable(table);
  const{error}=await requireSupabase().from(table).delete().eq("id",id);
  if(error)throw error;
}

export async function lookupOptions(table:string,labelColumn:string):Promise<LookupOption[]>{
  assertTable(table);
  if(!/^[a-z_]+$/.test(labelColumn))throw new Error("Invalid column.");
  const{data,error}=await requireSupabase().from(table).select("id,"+labelColumn).order(labelColumn).limit(500);
  if(error)throw error;
  return ((data??[]) as unknown as Row[]).map(r=>({value:String(r.id),label:String(r[labelColumn]??r.id)}));
}

/** Convert form string values into DB values: empty strings become null, numbers are parsed. */
export function coerceForm(values:Record<string,string>,types:Record<string,string>):Row{
  const out:Row={};
  for(const[k,v]of Object.entries(values)){
    const t=types[k];
    if(v===""||v===undefined){out[k]=null;continue}
    if(t==="number")out[k]=Number(v);
    else if(t==="datetime")out[k]=new Date(v).toISOString();
    else out[k]=v;
  }
  return out;
}

export const MANAGE_ROLES=["platform_owner","super_administrator","administrator","operations_manager","area_manager","site_supervisor","hr","compliance","finance"] as const;
export const ADMIN_ROLES=["platform_owner","super_administrator","administrator"] as const;
