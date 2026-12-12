import {describe,expect,it} from "vitest";
import {coerceForm} from "./crud";

describe("coerceForm",()=>{
  it("nulls empty values and parses numbers",()=>{
    expect(coerceForm({a:"",b:"3",c:"x"},{b:"number"})).toEqual({a:null,b:3,c:"x"});
  });
  it("converts datetime-local to ISO",()=>{
    const out=coerceForm({d:"2026-01-01T08:00"},{d:"datetime"});
    expect(typeof out.d).toBe("string");
    expect(String(out.d)).toMatch(/Z$/);
  });
});
