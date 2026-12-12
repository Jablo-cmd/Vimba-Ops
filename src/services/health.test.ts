import {describe,expect,it} from "vitest";
import {overallStatus} from "./health";

describe("overallStatus",()=>{
  it("is ok when quiet",()=>expect(overallStatus({dbLatencyMs:120,errors24h:0,aiFailures7d:0})).toBe("ok"));
  it("warns on errors, AI failures or slow database",()=>{
    expect(overallStatus({dbLatencyMs:120,errors24h:3,aiFailures7d:0})).toBe("warn");
    expect(overallStatus({dbLatencyMs:120,errors24h:0,aiFailures7d:1})).toBe("warn");
    expect(overallStatus({dbLatencyMs:1500,errors24h:0,aiFailures7d:0})).toBe("warn");
  });
  it("fails on very slow database or error storm",()=>{
    expect(overallStatus({dbLatencyMs:4000,errors24h:0,aiFailures7d:0})).toBe("fail");
    expect(overallStatus({dbLatencyMs:100,errors24h:80,aiFailures7d:0})).toBe("fail");
  });
});
