import {listEmployees,listSites,listPosts,listProfiles,tenantSettings} from "../services/operations";
import {useLoad} from "./kit";
export type Lookups={employees:Map<string,string>;sites:Map<string,string>;posts:Map<string,string>;users:Map<string,string>;tz:string;settings:Awaited<ReturnType<typeof tenantSettings>>|null};
/** Name lookups (RLS-scoped; a role that cannot read a table simply gets an empty map). */
export function useLookups(){
  return useLoad<Lookups>(async()=>{
    const safe=async<T,>(p:Promise<T[]>):Promise<T[]>=>{try{return await p}catch{return []}};
    const[e,s,p,u]=await Promise.all([safe(listEmployees()),safe(listSites()),safe(listPosts()),safe(listProfiles())]);
    let settings:Lookups["settings"]=null;try{settings=await tenantSettings()}catch{/* roles without tenant read keep defaults */}
    return{employees:new Map(e.map(x=>[String(x.id),`${String(x.employee_number)} ${String(x.full_name)}`])),sites:new Map(s.map(x=>[String(x.id),String(x.name)])),posts:new Map(p.map(x=>[String(x.id),String(x.name)])),users:new Map(u.map(x=>[String(x.user_id),String(x.full_name??x.role)])),tz:settings?.timezone??"Africa/Johannesburg",settings};
  },[]);
}
