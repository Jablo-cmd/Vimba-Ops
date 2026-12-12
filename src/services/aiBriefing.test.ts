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

import {parseReportInput,ruleBasedReport,type ReportData} from "../../supabase/functions/_shared/briefing";
const rd:ReportData={reportType:"weekly_operations",periodStart:"2026-12-05",periodEnd:"2026-12-12",days:7,
  incidents:{total:3,bySeverity:{high:1,low:2},byStatus:{open:1,closed:2},top:[{title:"Gate forced",severity:"high",status:"open",occurredAt:"2026-12-10"}]},
  attendance:{records:10,late:1,absent:1,completed:8},compliance:{exceptions:[{subject:"X",document:"PSIRA",status:"expired",expiry:"2026-11-01"}]},
  patrols:{completed:12,inProgress:1},shifts:{total:20,uncovered:2},leave:{pending:1,approved:2,rejected:0}};
describe("reports",()=>{
  it("validates report input",()=>{
    expect(parseReportInput({reportType:"incident_summary",days:30})).toEqual({reportType:"incident_summary",days:30});
    expect(parseReportInput({reportType:"incident_summary"})).toEqual({reportType:"incident_summary",days:7});
    expect(parseReportInput({reportType:"bogus"})).toHaveProperty("error");
    expect(parseReportInput({reportType:"incident_summary",days:0})).toHaveProperty("error");
    expect(parseReportInput({reportType:"incident_summary",days:500})).toHaveProperty("error");
  });
  it("tailors sections to the report type",()=>{
    const w=ruleBasedReport(rd);expect(w.body).toContain("## Incidents");expect(w.body).toContain("## Attendance and staffing");expect(w.body).toContain("## Compliance");expect(w.body).toContain("80% of 10");
    const c=ruleBasedReport({...rd,reportType:"compliance_status"});expect(c.body).toContain("## Compliance");expect(c.body).not.toContain("## Incidents");
    const i=ruleBasedReport({...rd,reportType:"incident_summary"});expect(i.body).toContain("Gate forced");expect(i.body).not.toContain("## Compliance");
    expect(w.headline).toContain("2026-12-05 to 2026-12-12");
  });
});
