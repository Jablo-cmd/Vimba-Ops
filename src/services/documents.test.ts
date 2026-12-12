import {describe,expect,it} from "vitest";
import {buildStoragePath,safeFileName,validateUpload} from "./documents";

describe("documents",()=>{
  it("accepts allowed files and rejects bad ones",()=>{
    expect(validateUpload({name:"a.pdf",size:100,type:"application/pdf"})).toBeNull();
    expect(validateUpload({name:"a.exe",size:100,type:"application/x-msdownload"})).toMatch(/Only PDF/);
    expect(validateUpload({name:"a.pdf",size:11*1024*1024,type:"application/pdf"})).toMatch(/10 MB/);
    expect(validateUpload({name:"a.pdf",size:0,type:"application/pdf"})).toMatch(/empty/);
  });
  it("sanitises file names and keeps the tenant folder first",()=>{
    expect(safeFileName("../../etc/passwd")).not.toContain("/");
    expect(safeFileName("..hidden.pdf").startsWith(".")).toBe(false);
    expect(safeFileName("")).toBe("file");
    expect(buildStoragePath("t1","id1","My File (1).pdf")).toBe("t1/id1-My_File_1_.pdf");
    expect(buildStoragePath("t1","id1","x").split("/")[0]).toBe("t1");
  });
});
