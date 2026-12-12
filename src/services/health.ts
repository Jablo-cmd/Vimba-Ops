import {requireSupabase} from "../lib/supabase";
import type {Row} from "./crud";

export type HealthReport={
  dbLatencyMs:number;errors24h:number;aiFailures7d:number;pendingUsers:number;expiredCompliance:number;
  recentErrors:Row[];recentAudit:Row[];checkedAt:string;
};

export async function runHealthCheck():Promise<HealthReport>{
  const db=requireSupabase();
  const since24=new Date(Date.now()-86400_000).toISOString();const since7=new Date(Date.now()-7*86400_000).toISOString();
  const t0=performance.now();
  const ping=await db.from("tenants").select("id",{count:"exact",head:true});
  const dbLatencyMs=Math.round(performance.now()-t0);
  if(ping.error)throw new Error("Database is not reachable.");
  const[errs,ai,pending,expired,recent,audit]=await Promise.all([
    db.from("client_errors").select("id",{count:"exact",head:true}).gte("created_at",since24),
    db.from("ai_analysis_runs").select("id",{count:"exact",head:true}).eq("status","failed").gte("created_at",since7),
    db.from("profiles").select("id",{count:"exact",head:true}).eq("status","pending"),
    db.from("compliance_items").select("id",{count:"exact",head:true}).eq("status","expired"),
    db.from("client_errors").select("id,message,url,created_at").order("created_at",{ascending:false}).limit(15),
    db.from("audit_log").select("id,action,entity_type,created_at").order("created_at",{ascending:false}).limit(15),
  ]);
  return {dbLatencyMs,errors24h:errs.count??0,aiFailures7d:ai.count??0,pendingUsers:pending.count??0,expiredCompliance:expired.count??0,
    recentErrors:(recent.data??[]) as unknown as Row[],recentAudit:(audit.data??[]) as unknown as Row[],checkedAt:new Date().toISOString()};
}

export type HealthStatus="ok"|"warn"|"fail";
export function overallStatus(r:Pick<HealthReport,"dbLatencyMs"|"errors24h"|"aiFailures7d">):HealthStatus{
  if(r.dbLatencyMs>3000||r.errors24h>=50)return "fail";
  if(r.dbLatencyMs>1000||r.errors24h>0||r.aiFailures7d>0)return "warn";
  return "ok";
}
