import {requireSupabase} from "../lib/supabase";

export type Briefing={id:string;kind?:"briefing"|"report";report_type?:string|null;period_start?:string|null;period_end?:string|null;briefing_date:string;status:"draft"|"approved"|"rejected";headline:string;body:string;metrics:Record<string,number>;model_provider:string|null;model_name:string|null;approved_at:string|null;created_at:string};
export type CopilotReply={conversationId:string;answer:string;toolsUsed:string[]};
export class CopilotError extends Error{constructor(message:string,readonly code?:string){super(message)}}

const BRIEFING_COLUMNS="id,kind,report_type,period_start,period_end,briefing_date,status,headline,body,metrics,model_provider,model_name,approved_at,created_at";

function isRecord(v:unknown):v is Record<string,unknown>{return typeof v==="object"&&v!==null}

async function invoke(body:Record<string,unknown>):Promise<unknown>{
  const res=await requireSupabase().functions.invoke("ai-copilot",{body}) as unknown as {data:unknown;error:unknown};
  if(res.error){
    const ctx=isRecord(res.error)?res.error.context:undefined;
    if(ctx instanceof Response){
      try{const payload:unknown=await ctx.clone().json();if(isRecord(payload)&&typeof payload.error==="string")throw new CopilotError(payload.error,typeof payload.code==="string"?payload.code:undefined)}
      catch(e){if(e instanceof CopilotError)throw e}
    }
    throw new CopilotError("The AI service is temporarily unavailable.");
  }
  return res.data;
}

export async function sendCopilotMessage(message:string,conversationId:string|null):Promise<CopilotReply>{
  const data=await invoke({action:"chat",message,conversationId});
  if(!isRecord(data)||typeof data.answer!=="string"||typeof data.conversationId!=="string")throw new CopilotError("The copilot returned an invalid response.");
  return {conversationId:data.conversationId,answer:data.answer,toolsUsed:Array.isArray(data.toolsUsed)?data.toolsUsed.filter((x):x is string=>typeof x==="string"):[]};
}

export async function generateBriefing():Promise<Briefing>{
  const data=await invoke({action:"briefing"});
  if(!isRecord(data)||!isRecord(data.briefing))throw new CopilotError("The briefing service returned an invalid response.");
  return data.briefing as unknown as Briefing;
}

export async function listBriefings(kind:"briefing"|"report"="briefing"):Promise<Briefing[]>{
  const res=await requireSupabase().from("ai_briefings").select(BRIEFING_COLUMNS).eq("kind",kind).order("created_at",{ascending:false}).limit(30);
  if(res.error)throw new CopilotError("Unable to load briefings.");
  return res.data??[];
}

export async function decideBriefing(id:string,status:"approved"|"rejected"):Promise<void>{
  const res=await requireSupabase().from("ai_briefings").update({status}).eq("id",id);
  if(res.error)throw new CopilotError("Unable to update the briefing. Only managers can approve or reject.");
}

export const REPORT_OPTIONS=[["weekly_operations","Operations report"],["incident_summary","Incident summary"],["compliance_status","Compliance status"],["attendance_summary","Attendance summary"]] as const;
export type ReportKind=typeof REPORT_OPTIONS[number][0];

export async function generateReport(reportType:ReportKind,days:number):Promise<Briefing>{
  const data=await invoke({action:"report",reportType,days});
  if(!isRecord(data)||!isRecord(data.briefing))throw new CopilotError("The report service returned an invalid response.");
  return data.briefing as unknown as Briefing;
}

export type AnomalyInsight={id:string;insight_type:string;severity:string;title:string;summary:string;rationale:string|null;confidence:number|null;recommended_actions:unknown[];created_at:string};
export async function detectAnomalies():Promise<{insights:AnomalyInsight[]}>{
  const data=await invoke({action:"anomalies"});
  if(!isRecord(data)||!Array.isArray(data.insights))throw new CopilotError("The analysis returned an invalid response.");
  return {insights:data.insights as AnomalyInsight[]};
}
