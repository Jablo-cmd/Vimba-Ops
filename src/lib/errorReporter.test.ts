import {beforeEach,describe,expect,it} from "vitest";
import {resetReporterForTests,sanitizeUrl,shouldReport} from "./errorReporter";

describe("errorReporter",()=>{
  beforeEach(()=>resetReporterForTests());
  it("strips query strings and fragments",()=>{
    expect(sanitizeUrl("https://app.example.com/roster?token=abc#x")).toBe("https://app.example.com/roster");
    expect(sanitizeUrl("/clients?id=1")).toBe("/clients");
  });
  it("dedupes identical messages and caps volume",()=>{
    const t=1_000_000;
    expect(shouldReport("a",t)).toBe(true);
    expect(shouldReport("a",t+1000)).toBe(false);
    for(const m of ["b","c","d","e"])expect(shouldReport(m,t+2000)).toBe(true);
    expect(shouldReport("f",t+3000)).toBe(false);
    expect(shouldReport("f",t+61_000)).toBe(true);
  });
});
