import {supabase} from "./supabase";

const MAX_PER_MINUTE=5;
const seen=new Map<string,number>();
let windowStart=0;let sentInWindow=0;

/** Strips query strings and fragments so tokens or personal data in URLs are never stored. */
export function sanitizeUrl(url:string):string{
  try{const u=new URL(url,"http://local");return (u.origin==="http://local"?"":u.origin)+u.pathname}catch{return ""}
}
export function shouldReport(message:string,now:number):boolean{
  if(now-windowStart>60_000){windowStart=now;sentInWindow=0}
  if(sentInWindow>=MAX_PER_MINUTE)return false;
  const last=seen.get(message);
  if(last!==undefined&&now-last<300_000)return false;
  seen.set(message,now);sentInWindow+=1;
  if(seen.size>100)seen.clear();
  return true;
}
export function resetReporterForTests(){seen.clear();windowStart=0;sentInWindow=0}

export async function reportError(error:unknown,context?:string):Promise<void>{
  try{
    if(!supabase)return;
    const message=(error instanceof Error?error.message:String(error)).slice(0,1000)||"Unknown error";
    if(!shouldReport(message,Date.now()))return;
    const{data}=await supabase.auth.getUser();
    if(!data.user)return;
    await supabase.from("client_errors").insert({
      message:context?`${context}: ${message}`.slice(0,1000):message,
      stack:error instanceof Error?error.stack?.slice(0,4000)??null:null,
      url:sanitizeUrl(window.location.href).slice(0,500),
      user_agent:navigator.userAgent.slice(0,300),
    });
  }catch{/* monitoring must never break the app */}
}

export function installGlobalErrorHandlers(){
  window.addEventListener("error",e=>{void reportError(e.error??e.message,"window.onerror")});
  window.addEventListener("unhandledrejection",e=>{void reportError(e.reason,"unhandledrejection")});
}
