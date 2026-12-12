import {describe,expect,it} from "vitest";
import {matchCheckpoint,normaliseCode,patrolProgress,type Checkpoint} from "./patrols";

const cps:Checkpoint[]=[{id:"1",route_id:"r",name:"Gate",sequence:1,code:"GATE-01"},{id:"2",route_id:"r",name:"Roof",sequence:2,code:"roof-02"},{id:"3",route_id:"r",name:"Vault",sequence:3,code:"VAULT-03"}];
describe("patrols",()=>{
  it("matches codes ignoring case and whitespace",()=>{
    expect(matchCheckpoint("  gate-01 ",cps)?.id).toBe("1");
    expect(matchCheckpoint("ROOF-02",cps)?.id).toBe("2");
    expect(matchCheckpoint("nope",cps)).toBeNull();
    expect(matchCheckpoint("   ",cps)).toBeNull();
    expect(normaliseCode(" a-1 ")).toBe("A-1");
  });
  it("tracks progress and missed checkpoints in order",()=>{
    const p=patrolProgress(cps,new Set(["2"]));
    expect(p).toMatchObject({total:3,done:1,complete:false});
    expect(p.missed.map(m=>m.name)).toEqual(["Gate","Vault"]);
    expect(patrolProgress(cps,new Set(["1","2","3"])).complete).toBe(true);
    expect(patrolProgress([],new Set()).complete).toBe(false);
  });
});
