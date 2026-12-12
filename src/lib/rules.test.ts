import {describe,it,expect} from "vitest";
import {intervalsOverlap,violatesRestPeriod,assignmentProblem,shiftCoverage,weeklyOvertime,hoursBetween} from "./rostering";
import {classifyAttendance,lateMinutes} from "./attendance";
import {complianceStatus,complianceGap,daysUntil} from "./compliance";
import {haversineMeters,withinRadius,isValidCoordinate} from "./geo";
import {csvCell,toCsv} from "./csv";
import {validateRange,localDayStartUtc,rangeBoundsUtc,isISODate} from "./dateRange";
import {calculateSiteRisks,riskLevel} from "./riskModel";
import {ScanQueue,type QueuedScan,type StorageLike} from "./offlineQueue";
import {requiredText,optionalEmail,optionalPhone,optionalCoordinate,coordinatePair,shiftTimes,required} from "./validation";
const d=(s:string)=>new Date(s);
const iv=(a:string,b:string)=>({start:d(a),end:d(b)});

describe("rostering",()=>{
  it("detects overlap but not back-to-back shifts",()=>{
    expect(intervalsOverlap(iv("2026-01-01T08:00Z","2026-01-01T16:00Z"),iv("2026-01-01T12:00Z","2026-01-01T20:00Z"))).toBe(true);
    expect(intervalsOverlap(iv("2026-01-01T08:00Z","2026-01-01T16:00Z"),iv("2026-01-01T16:00Z","2026-01-02T00:00Z"))).toBe(false);
  });
  it("handles shifts that cross midnight",()=>{
    const night=iv("2026-01-01T22:00Z","2026-01-02T06:00Z");
    expect(intervalsOverlap(night,iv("2026-01-02T05:00Z","2026-01-02T13:00Z"))).toBe(true);
    expect(hoursBetween(night)).toBe(8);
  });
  it("enforces the configured rest period in both directions",()=>{
    const a=iv("2026-01-01T08:00Z","2026-01-01T16:00Z");
    expect(violatesRestPeriod(a,iv("2026-01-01T18:00Z","2026-01-02T02:00Z"),8)).toBe(true);
    expect(violatesRestPeriod(iv("2026-01-01T18:00Z","2026-01-02T02:00Z"),a,8)).toBe(true);
    expect(violatesRestPeriod(a,iv("2026-01-02T00:00Z","2026-01-02T08:00Z"),8)).toBe(false);
  });
  it("reports the first assignment problem",()=>{
    const ex=[iv("2026-01-01T08:00Z","2026-01-01T16:00Z")];
    expect(assignmentProblem(iv("2026-01-01T12:00Z","2026-01-01T20:00Z"),ex,8)).toBe("overlap");
    expect(assignmentProblem(iv("2026-01-01T18:00Z","2026-01-02T02:00Z"),ex,8)).toBe("rest_period");
    expect(assignmentProblem(iv("2026-01-02T08:00Z","2026-01-02T16:00Z"),ex,8)).toBeNull();
  });
  it("computes coverage and rejects invalid counts",()=>{
    expect(shiftCoverage(2,0)).toMatchObject({shortage:2,status:"understaffed"});
    expect(shiftCoverage(2,2).status).toBe("covered");
    expect(shiftCoverage(1,2)).toMatchObject({surplus:1,status:"overstaffed"});
    expect(()=>shiftCoverage(-1,0)).toThrow(RangeError);
  });
  it("computes overtime against a configurable threshold",()=>{
    expect(weeklyOvertime([12,12,12,12,12],45)).toEqual({total:60,overtime:15,threshold:45});
    expect(weeklyOvertime([8,8],45).overtime).toBe(0);
  });
});

describe("attendance",()=>{
  const start=d("2026-01-01T08:00:00Z");
  it("classifies each lifecycle state",()=>{
    const base={shiftStart:start,graceMinutes:10};
    expect(classifyAttendance({...base,now:d("2026-01-01T07:00Z")})).toBe("upcoming");
    expect(classifyAttendance({...base,now:d("2026-01-01T08:05Z")})).toBe("awaiting_clock_in");
    expect(classifyAttendance({...base,now:d("2026-01-01T08:30Z")})).toBe("missing");
    expect(classifyAttendance({...base,now:d("2026-01-01T09:00Z"),clockIn:d("2026-01-01T08:02Z"),lateMinutes:0})).toBe("attended");
    expect(classifyAttendance({...base,now:d("2026-01-01T09:00Z"),clockIn:d("2026-01-01T08:30Z"),lateMinutes:30})).toBe("late");
    expect(classifyAttendance({...base,now:d("2026-01-01T09:00Z"),recordedAbsent:true})).toBe("absent_recorded");
    expect(classifyAttendance({...base,now:d("2026-01-01T09:00Z"),cancelled:true})).toBe("cancelled");
  });
  it("only flags lateness beyond the grace period",()=>{
    expect(lateMinutes(start,d("2026-01-01T08:10:00Z"),10)).toBe(0);
    expect(lateMinutes(start,d("2026-01-01T08:11:00Z"),10)).toBe(11);
  });
});

describe("compliance",()=>{
  it("computes expiry status from configured warning days",()=>{
    const base={today:"2026-06-01",warningDays:30};
    expect(complianceStatus({...base,expiry:"2026-05-31"})).toBe("expired");
    expect(complianceStatus({...base,expiry:"2026-06-01"})).toBe("expiring");
    expect(complianceStatus({...base,expiry:"2026-07-01"})).toBe("expiring");
    expect(complianceStatus({...base,expiry:"2026-07-02"})).toBe("valid");
    expect(complianceStatus({...base,expiry:null})).toBe("no_expiry");
    expect(complianceStatus({...base,expiry:"2026-07-02",superseded:true})).toBe("superseded");
    expect(complianceStatus({...base,expiry:"2026-07-02",rejected:true})).toBe("rejected");
    expect(daysUntil("2026-03-01","2026-02-01")).toBe(28);
  });
  it("identifies missing, expired and unverified gaps",()=>{
    expect(complianceGap([])).toBe("missing");
    expect(complianceGap([{status:"superseded",verified:true}])).toBe("missing");
    expect(complianceGap([{status:"expired",verified:true}])).toBe("expired");
    expect(complianceGap([{status:"valid",verified:false}])).toBe("unverified");
    expect(complianceGap([{status:"valid",verified:true}])).toBeNull();
    expect(complianceGap([{status:"expiring",verified:true},{status:"expired",verified:true}])).toBeNull();
  });
});

describe("geo",()=>{
  it("computes great-circle distance",()=>{
    expect(haversineMeters(-26.2041,28.0473,-26.2041,28.0473)).toBeCloseTo(0,5);
    expect(haversineMeters(-26.2041,28.0473,-33.9249,18.4241)/1000).toBeGreaterThan(1250);
    expect(haversineMeters(0,0,0,1)).toBeCloseTo(111195,-2);
  });
  it("validates coordinates and radius",()=>{
    expect(isValidCoordinate(95,0)).toBe(false);
    expect(withinRadius(-26.20411,28.04731,-26.2041,28.0473,50)).toBe(true);
    expect(withinRadius(-26.3,28.2,-26.2041,28.0473,50)).toBe(false);
    expect(withinRadius(NaN,0,0,0,50)).toBe(false);
  });
});

describe("csv",()=>{
  it("escapes delimiters, quotes and newlines",()=>expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"'));
  it("neutralises spreadsheet formula injection",()=>{
    for(const v of ["=1+1","+1","-1","@SUM(A1)","\tx"])expect(csvCell(v).startsWith("'")||csvCell(v).startsWith("\"'")).toBe(true);
    expect(csvCell("normal")).toBe("normal");
  });
  it("renders header and rows with CRLF",()=>{
    expect(toCsv([{a:1,b:"x,y"},{a:null,b:undefined}],[{key:"a",label:"A"},{key:"b",label:"B"}])).toBe('A,B\r\n1,"x,y"\r\n,\r\n');
  });
});

describe("date ranges",()=>{
  it("validates inclusive ranges",()=>{
    expect(validateRange({from:"2026-01-01",to:"2026-01-31"})).toBeNull();
    expect(validateRange({from:"2026-02-01",to:"2026-01-31"})).toMatch(/not be after/);
    expect(validateRange({from:"2026-02-30",to:"2026-03-01"})).toMatch(/valid dates/);
    expect(validateRange({from:"2024-01-01",to:"2026-01-01"})).toMatch(/exceed/);
    expect(isISODate("2026-13-01")).toBe(false);
  });
  it("converts local days to UTC instants in the tenant timezone",()=>{
    expect(localDayStartUtc("2026-06-01","Africa/Johannesburg").toISOString()).toBe("2026-05-31T22:00:00.000Z");
    expect(rangeBoundsUtc({from:"2026-06-01",to:"2026-06-01"},"Africa/Johannesburg")).toEqual({start:"2026-05-31T22:00:00.000Z",end:"2026-06-01T22:00:00.000Z"});
    expect(localDayStartUtc("2026-01-15","UTC").toISOString()).toBe("2026-01-15T00:00:00.000Z");
  });
});

describe("site risk",()=>{
  const sites=[{id:"s1",name:"Alpha"},{id:"s2",name:"Bravo"}] as [{id:string;name:string},{id:string;name:string}];
  const window={start:"2026-01-01T00:00:00Z",end:"2026-02-01T00:00:00Z"};
  it("associates incidents with the correct site and respects the window",()=>{
    const r=calculateSiteRisks({sites,window,activeStaffBySite:{s1:2,s2:2},complianceGapsBySite:{},incidents:[
      {site_id:"s1",severity:"critical",status:"open",occurred_at:"2026-01-10T00:00:00Z"},
      {site_id:"s1",severity:"critical",status:"closed",occurred_at:"2025-12-31T23:59:59Z"},   // outside window
      {site_id:"s2",severity:"low",status:"closed",occurred_at:"2026-01-10T00:00:00Z"},
      {site_id:null,severity:"critical",status:"open",occurred_at:"2026-01-10T00:00:00Z"}]});
    expect(r[0]!).toMatchObject({siteId:"s1",score:27,level:"medium",basis:"deterministic_rules"});
    expect(r[1]!).toMatchObject({siteId:"s2",score:2,level:"low"});
  });
  it("caps contributions, flags unstaffed sites and never returns a probability",()=>{
    const many=Array.from({length:20},()=>({site_id:"s1",severity:"critical" as const,status:"open",occurred_at:"2026-01-05T00:00:00Z"}));
    const [r]=calculateSiteRisks({sites:[sites[0]],window,activeStaffBySite:{},complianceGapsBySite:{s1:10},incidents:many});
    expect(r!.score).toBe(94);expect(r!.level).toBe("critical");expect(r!.drivers.join()).toMatch(/No active employee/);
    expect("confidence" in r!).toBe(false);
  });
  it("rejects an inverted window and maps levels",()=>{
    expect(()=>calculateSiteRisks({sites,window:{start:window.end,end:window.start},activeStaffBySite:{},complianceGapsBySite:{},incidents:[]})).toThrow(RangeError);
    expect([0,25,50,75].map(riskLevel)).toEqual(["low","medium","high","critical"]);
  });
});

describe("offline scan queue",()=>{
  const mem=():StorageLike=>{const m=new Map<string,string>();return{getItem:k=>m.get(k)??null,setItem:(k,v)=>void m.set(k,v)}};
  const ev=(id:string):QueuedScan=>({clientEventId:id,runId:"r",checkpointId:"c",observedAt:"2026-01-01T00:00:00Z",method:"gps",lat:1,lng:1});
  it("prevents duplicate events and persists across reloads",()=>{
    const st=mem();const q=new ScanQueue(st);
    expect(q.enqueue(ev("a"))).toBe(true);expect(q.enqueue(ev("a"))).toBe(false);
    expect(new ScanQueue(st).pending()).toHaveLength(1);
  });
  it("keeps events through connection loss and syncs in order on recovery",async()=>{
    const q=new ScanQueue(mem());q.enqueue(ev("a"));q.enqueue(ev("b"));
    const sent:string[]=[];let online=false;
    const send=(e:QueuedScan)=>{if(!online)return Promise.reject(new Error("offline"));sent.push(e.clientEventId);return Promise.resolve("ok" as const)};
    expect(await q.flush(send)).toMatchObject({synced:0,remaining:2,stoppedOnError:"offline"});
    online=true;
    expect(await q.flush(send)).toMatchObject({synced:2,remaining:0});
    expect(sent).toEqual(["a","b"]);
  });
  it("surfaces server rejections instead of silently dropping or retrying them",async()=>{
    const q=new ScanQueue(mem());q.enqueue(ev("a"));q.enqueue(ev("b"));
    const r=await q.flush(e=>Promise.resolve(e.clientEventId==="a"?{rejected:"patrol is completed"}:"ok" as const));
    expect(r).toMatchObject({synced:1,rejected:1});
    expect(q.rejected()[0]!.lastError).toBe("patrol is completed");
    q.dismissRejected("a");expect(q.list()).toHaveLength(0);
  });
  it("tolerates corrupt storage",()=>{const st=mem();st.setItem("vimba.patrol.queue.v1","{bad");expect(new ScanQueue(st).list()).toEqual([]);});
});

describe("form validation",()=>{
  it("validates fields",()=>{
    expect(requiredText(" ","Name")).toMatch(/required/);expect(requiredText("x".repeat(201),"Name")).toMatch(/at most/);expect(requiredText("ok","Name")).toBeNull();
    expect(optionalEmail("a@b.co")).toBeNull();expect(optionalEmail("nope")).toMatch(/valid/);expect(optionalEmail("")).toBeNull();
    expect(optionalPhone("+27 82 000 0000")).toBeNull();expect(optionalPhone("abc")).toMatch(/valid/);
    expect(optionalCoordinate("-26.2","lat")).toBeNull();expect(optionalCoordinate("91","lat")).toMatch(/Latitude/);expect(optionalCoordinate("181","lng")).toMatch(/Longitude/);
    expect(coordinatePair("1","")).toMatch(/both/);expect(coordinatePair("","")).toBeNull();
    expect(shiftTimes("2026-01-01T08:00","2026-01-01T07:00")).toMatch(/after/);expect(shiftTimes("2026-01-01T08:00","2026-01-02T09:00")).toMatch(/24 hours/);expect(shiftTimes("2026-01-01T22:00","2026-01-02T06:00")).toBeNull();
    expect(()=>required("","X")).toThrow("X is required.");
  });
});
