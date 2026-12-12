import {describe,expect,it} from "vitest";
import {parseChatInput,pressureScore,postureLabel,ruleBasedBriefing,type Snapshot} from "../../supabase/functions/_shared/briefing";

const base:Snapshot={generatedAt:"2026-01-01T00:00:00Z",counts:{activeSites:3,activeEmployees:10,onDutyToday:6,openIncidents:2,criticalOpenIncidents:1,complianceExceptions:2,attendanceExceptionsToday:1,uncoveredShiftsNext48h:1,unstaffedSites:0,pendingLeave:2},
  openIncidents:[{title:"Gate forced",severity:"critical",status:"open",site:"Mall",occurredAt:"2026-01-01"}],complianceExceptions:[{subject:"A Guard",document:"PSIRA",status:"expiring",expiry:"2026-02-01"}],unstaffedSites:[]};

describe("briefing helpers",()=>{
  it("scores and labels pressure",()=>{
    expect(pressureScore(base.counts)).toBe(20+8+12+5+8);
    expect(postureLabel(10)).toBe("Stable");expect(postureLabel(30)).toBe("Elevated");expect(postureLabel(80)).toBe("High");
    expect(pressureScore({...base.counts,criticalOpenIncidents:9})).toBe(100);
  });
  it("builds a rules briefing with all sections and actions",()=>{
    const b=ruleBasedBriefing(base);
    expect(b.headline).toContain("Elevated");
    for(const h of ["## Overview","## Incidents","## Staffing","## Compliance","## Suggested actions"])expect(b.body).toContain(h);
    expect(b.body).toContain("Gate forced");expect(b.body).toContain("PSIRA");
  });
  it("handles an empty snapshot",()=>{
    const z=ruleBasedBriefing({...base,counts:{...base.counts,openIncidents:0,criticalOpenIncidents:0,complianceExceptions:0,uncoveredShiftsNext48h:0,attendanceExceptionsToday:0,pendingLeave:0},openIncidents:[],complianceExceptions:[]});
    expect(z.headline).toContain("Stable");expect(z.body).toContain("No urgent actions");
  });
  it("validates chat input",()=>{
    expect(parseChatInput({message:"  hi "})).toEqual({message:"hi",conversationId:null});
    expect(parseChatInput({message:""})).toHaveProperty("error");
    expect(parseChatInput({message:"x".repeat(2001)})).toHaveProperty("error");
    expect(parseChatInput({message:"a",conversationId:"nope"})).toHaveProperty("error");
    expect(parseChatInput(null)).toHaveProperty("error");
  });
});
