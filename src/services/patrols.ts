import {requireSupabase} from "../lib/supabase";
import {getMyProfile} from "./api";
import type {Row} from "./crud";

export type Checkpoint={id:string;route_id:string;name:string;sequence:number;code:string};

export const normaliseCode=(code:string)=>code.trim().toUpperCase();

export function matchCheckpoint(code:string,checkpoints:Checkpoint[]):Checkpoint|null{
  const c=normaliseCode(code);
  if(!c)return null;
  return checkpoints.find(x=>normaliseCode(x.code)===c)??null;
}

export function patrolProgress(checkpoints:Checkpoint[],scannedIds:Set<string>){
  const total=checkpoints.length;const done=checkpoints.filter(c=>scannedIds.has(c.id)).length;
  const missed=checkpoints.filter(c=>!scannedIds.has(c.id)).sort((a,b)=>a.sequence-b.sequence);
  return {total,done,missed,complete:total>0&&done===total};
}

export async function listCheckpoints():Promise<Checkpoint[]>{
  const res=await requireSupabase().from("patrol_checkpoints").select("id,route_id,name,sequence,code").eq("status","active").order("sequence").limit(1000);
  if(res.error)throw new Error("Unable to load checkpoints.");
  return res.data??[];
}
export async function listScanEvents(runIds:string[]):Promise<Row[]>{
  if(!runIds.length)return [];
  const res=await requireSupabase().from("patrol_checkpoint_events").select("id,run_id,checkpoint_id,scanned_at").in("run_id",runIds).limit(5000);
  if(res.error)throw new Error("Unable to load scans.");
  return res.data??[];
}

function currentPosition():Promise<{latitude:number;longitude:number}|null>{
  return new Promise(resolve=>{
    if(typeof navigator==="undefined"||!navigator.geolocation){resolve(null);return}
    navigator.geolocation.getCurrentPosition(
      p=>resolve({latitude:Math.round(p.coords.latitude*1e6)/1e6,longitude:Math.round(p.coords.longitude*1e6)/1e6}),
      ()=>resolve(null),{timeout:5000,maximumAge:60000});
  });
}

export async function scanCheckpoint(runId:string,checkpoint:Checkpoint,method:"code"|"qr"|"nfc"|"manual"="code"){
  const profile=await getMyProfile();if(!profile?.tenant_id)throw new Error("No tenant.");
  const pos=await currentPosition();
  const res=await requireSupabase().from("patrol_checkpoint_events").insert({tenant_id:profile.tenant_id,run_id:runId,checkpoint_id:checkpoint.id,method,latitude:pos?.latitude??null,longitude:pos?.longitude??null});
  if(res.error){
    if(res.error.code==="23505")throw new Error("This checkpoint was already scanned on this patrol.");
    throw new Error("Unable to record the scan.");
  }
  return {located:!!pos};
}
