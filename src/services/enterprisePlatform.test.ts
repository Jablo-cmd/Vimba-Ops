import {describe,expect,it} from "vitest";
import {derivePlatformSignals,IMPLEMENTATION_STATUS,moduleReadiness,PLATFORM_MODULES,type PlatformSnapshot} from "./enterprisePlatform";

const snapshot:PlatformSnapshot={analytics:{tenant_id:"t",tenant_name:"T",active_sites:3,active_employees:5,on_duty_today:2,open_incidents:2,compliance_exceptions:1,attendance_exceptions:1,patrols_completed_24h:4},understaffedShifts:2,sites:3};

describe("enterprise platform honesty",()=>{
  it("passes through database counts without inventing a composite score",()=>{
    const s=derivePlatformSignals(snapshot);
    expect(s).toEqual({activeSites:3,activeEmployees:5,onDuty:2,openIncidents:2,complianceExceptions:1,attendanceExceptions:1,understaffedFutureShifts:2});
    expect(Object.keys(s)).not.toContain("operationalPressure");
  });
  it("reports null, not zero, when analytics are unavailable",()=>{
    expect(derivePlatformSignals({analytics:null,understaffedShifts:0,sites:0}).openIncidents).toBeNull();
  });
  it("never labels an unbuilt module as live",()=>{
    expect(Object.keys(PLATFORM_MODULES)).toHaveLength(12);
    for(const k of Object.keys(IMPLEMENTATION_STATUS))expect(["counts","planned"]).toContain(moduleReadiness(k as keyof typeof PLATFORM_MODULES).status);
    for(const m of ["digital-twin","intelligent-rostering","benchmarking","automated-reporting"] as const)expect(moduleReadiness(m).status).toBe("planned");
  });
});
