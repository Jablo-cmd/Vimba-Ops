import {describe,expect,it} from "vitest";
import {bucketDaily,detectAnomaly,mean,stddev} from "../../supabase/functions/_shared/anomaly";

const flat=(n:number,v:number)=>Array.from({length:n},(_,i)=>v+(i%2?0.4:-0.4));
describe("anomaly detection",()=>{
  it("computes stats",()=>{expect(mean([1,2,3])).toBe(2);expect(stddev([2,2,2])).toBe(0);expect(stddev([1])).toBe(0)});
  it("needs enough history",()=>expect(detectAnomaly({label:"x",days:[1,2,3]})).toBeNull());
  it("ignores normal variation",()=>expect(detectAnomaly({label:"Incidents",days:[...flat(28,3),...flat(7,3)]})).toBeNull());
  it("flags a sustained spike",()=>{
    const a=detectAnomaly({label:"Incidents",days:[...flat(28,2),...flat(7,6)]});
    expect(a).not.toBeNull();expect(a?.direction).toBe("up");expect(a?.severity).toBe("high");expect(a?.summary).toContain("Incidents averaged");
  });
  it("flags a drop but not tiny absolute changes",()=>{
    expect(detectAnomaly({label:"Patrols",days:[...flat(28,10),...flat(7,3)]})?.direction).toBe("down");
    expect(detectAnomaly({label:"Rare",days:[...new Array<number>(28).fill(0),...new Array<number>(7).fill(0)]})).toBeNull();
  });
  it("buckets dates into daily counts",()=>{
    const today=new Date("2026-12-12T10:00:00Z");
    const out=bucketDaily(["2026-12-12T01:00:00Z","2026-12-12T23:00:00Z","2026-12-11T05:00:00Z","2026-11-01T00:00:00Z","bad"],3,today);
    expect(out).toEqual([0,1,2]);
  });
});
