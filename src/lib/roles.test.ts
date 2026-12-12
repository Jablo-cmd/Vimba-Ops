import shell from "../components/AppShell.tsx?raw";
import {describe,expect,it} from "vitest";
import {canAccessPath,can,ROLES} from "./roles";

describe("route and capability map",()=>{
  const navPaths=[...shell.matchAll(/\["(\/[a-z/-]*)","[^"]+",[A-Za-z0-9]+\]/g)].map(m=>m[1]!);
  it("every navigation entry has an explicit role boundary",()=>{
    expect(navPaths.length).toBeGreaterThan(20);
    for(const p of navPaths)expect(ROLES.some(r=>canAccessPath(r,p)),p).toBe(true);
  });
  it("sensitive pages exclude guards and client users",()=>{
    for(const p of ["/users","/audit","/workforce","/roster","/contracts"])for(const r of ["guard","client_user","client_administrator"] as const)expect(canAccessPath(r,p),`${r} ${p}`).toBe(false);
  });
  it("only HR/admin roles can reach user administration",()=>{
    expect(ROLES.filter(r=>canAccessPath(r,"/users"))).toEqual(["platform_owner","super_administrator","administrator","hr"]);
  });
  it("guards can report incidents but not close them",()=>{
    expect(can("guard","reportIncident")).toBe(true);expect(can("guard","closeIncidents")).toBe(false);expect(can("site_supervisor","closeIncidents")).toBe(false);
  });
});
