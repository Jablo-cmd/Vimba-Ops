/**
 * Offline-first event queue for patrol scans. Events carry a device-generated UUID so the server (unique tenant_id+client_event_id)
 * makes replays idempotent. Business rejections are kept visible as "rejected"; network failures are retried.
 */
export type QueuedScan={clientEventId:string;runId:string;checkpointId:string;observedAt:string;method:"gps"|"qr"|"manual";lat?:number;lng?:number;accuracyM?:number;qrToken?:string;evidencePath?:string};
export type QueueItem={event:QueuedScan;state:"pending"|"synced"|"rejected";attempts:number;lastError?:string};
export type StorageLike={getItem(k:string):string|null;setItem(k:string,v:string):void};
export type SendResult="ok"|{rejected:string}; // throw for transient (network) failure
const KEY="vimba.patrol.queue.v1";
export function newEventId():string{return crypto.randomUUID()}
export class ScanQueue{
  private items:QueueItem[];
  constructor(private storage:StorageLike,private key=KEY){
    try{const raw=storage.getItem(key);this.items=raw?JSON.parse(raw) as QueueItem[]:[]}catch{this.items=[]}
  }
  private save(){this.storage.setItem(this.key,JSON.stringify(this.items))}
  enqueue(event:QueuedScan):boolean{
    if(this.items.some(i=>i.event.clientEventId===event.clientEventId))return false; // duplicate prevention
    this.items.push({event,state:"pending",attempts:0});this.save();return true;
  }
  list():readonly QueueItem[]{return this.items}
  pending():QueueItem[]{return this.items.filter(i=>i.state==="pending")}
  rejected():QueueItem[]{return this.items.filter(i=>i.state==="rejected")}
  /** Flush in capture order; stops at the first transient failure to preserve ordering. Returns counts for display. */
  async flush(send:(e:QueuedScan)=>Promise<SendResult>){
    let synced=0,rejected=0,stoppedOnError:string|null=null;
    for(const item of this.items.filter(i=>i.state==="pending")){
      item.attempts+=1;
      try{
        const r=await send(item.event);
        if(r==="ok"){item.state="synced";item.lastError=undefined;synced++}
        else{item.state="rejected";item.lastError=r.rejected;rejected++}
      }catch(e){item.lastError=e instanceof Error?e.message:"Network error";stoppedOnError=item.lastError;this.save();break}
      this.save();
    }
    this.items=this.items.filter(i=>i.state!=="synced");this.save();
    return{synced,rejected,stoppedOnError,remaining:this.pending().length};
  }
  dismissRejected(clientEventId:string){this.items=this.items.filter(i=>!(i.state==="rejected"&&i.event.clientEventId===clientEventId));this.save()}
}
