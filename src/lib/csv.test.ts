import {describe,expect,it} from "vitest";
import {csvCell,toCsv} from "./csv";

describe("csv",()=>{
  it("escapes quotes, commas and newlines",()=>{
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("x\ny")).toBe('"x\ny"');
  });
  it("neutralises spreadsheet formulas",()=>{
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("@cmd")).toBe("'@cmd");
  });
  it("renders nulls as empty and builds header + rows",()=>{
    expect(toCsv([{a:1,b:null}],[{key:"a",label:"A"},{key:"b",label:"B"}])).toBe("A,B\r\n1,\r\n");
  });
});
