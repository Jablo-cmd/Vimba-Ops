import {describe,expect,it} from "vitest";
import {RISK_WEIGHTS,calculateSiteRisks} from "../lib/riskModel";

describe("site risk is transparent and windowed",()=>{
  const window={start:"2026-01-01T00:00:00Z",end:"2026-02-01T00:00:00Z"};
  it("counts only incidents at the site inside the window and explains the drivers",()=>{
    const [r]=calculateSiteRisks({sites:[{id:"s1",name:"Alpha"}],window,activeStaffBySite:{},complianceGapsBySite:{s1:1},
      incidents:[{site_id:"s1",severity:"high",status:"open",occurred_at:"2026-01-10T00:00:00Z"},{site_id:"s1",severity:"critical",status:"closed",occurred_at:"2025-12-10T00:00:00Z"},{site_id:"s2",severity:"critical",status:"open",occurred_at:"2026-01-10T00:00:00Z"}]});
    expect(r!.score).toBe(RISK_WEIGHTS.severity.high*RISK_WEIGHTS.openMultiplier+RISK_WEIGHTS.complianceGap+RISK_WEIGHTS.noStaff);
    expect(r!.drivers).toEqual(["1 incident(s) in window (1 open)","1 compliance gap(s)","No active employee assigned to site"]);
    expect(r!.basis).toBe("deterministic_rules");
  });
  it("says so when no rule fires instead of inventing a driver",()=>{
    const [r]=calculateSiteRisks({sites:[{id:"s1",name:"A"}],window,activeStaffBySite:{s1:2},complianceGapsBySite:{},incidents:[]});
    expect(r!.score).toBe(0);expect(r!.drivers).toEqual(["No rule triggered in the selected window"]);
  });
});
