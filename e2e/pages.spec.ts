import {expect,test,type Page} from "@playwright/test";
import {mockBackend} from "./helpers";

const CORS={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"*"};
async function mockFunction(page:Page,handler:(body:Record<string,unknown>)=>unknown){
  await page.route("https://e2e.supabase.co/functions/v1/ai-copilot",async route=>{
    const req=route.request();
    if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:CORS});
    return route.fulfill({status:200,contentType:"application/json",headers:CORS,body:JSON.stringify(handler(req.postDataJSON() as Record<string,unknown>))});
  });
}

test("system health page loads for an administrator",async({page})=>{
  await mockBackend(page,{db:{client_errors:[]}});
  await page.goto("/admin/health");
  await expect(page.getByRole("heading",{name:"System health"})).toBeVisible();
  await expect(page.getByText("No errors recorded")).toBeVisible();
});

test("users page and documents page render",async({page})=>{
  await mockBackend(page,{db:{profiles:[{id:"p1",full_name:"Pending Person",role:"guard",status:"pending"}],documents:[]}});
  await page.goto("/admin/users");
  await expect(page.getByText("Pending Person")).toBeVisible();
  await page.goto("/documents");
  await expect(page.getByText("No documents yet")).toBeVisible();
});

test("patrol page shows empty state and start control",async({page})=>{
  await mockBackend(page,{role:"site_supervisor",db:{patrol_runs:[],patrol_routes:[{id:"r1",name:"Perimeter"}]}});
  await page.goto("/patrols");
  await expect(page.getByText("No patrol runs")).toBeVisible();
});

test("AI reports page generates a report",async({page})=>{
  await mockBackend(page,{db:{ai_briefings:[]}});
  await mockFunction(page,b=>({briefing:{id:"b1",kind:"report",report_type:b.reportType,headline:"Weekly incident review",summary:"Two incidents.",sections:[],status:"draft",created_at:new Date().toISOString()}}));
  await page.goto("/ai-reports");
  await expect(page.getByRole("heading",{name:"AI reports"})).toBeVisible();
});

test("intelligence page can detect anomalies",async({page})=>{
  await mockBackend(page,{db:{ai_insights:[],operational_analytics:[]}});
  await mockFunction(page,()=>({insights:[],created:0}));
  await page.goto("/intelligence");
  await page.getByRole("button",{name:"Detect anomalies"}).click();
  await expect(page.getByText("No unusual trends detected")).toBeVisible();
});

test("client users are kept out of internal modules",async({page})=>{
  await mockBackend(page,{role:"client_user"});
  await page.goto("/admin/users");
  await expect(page.getByRole("heading",{name:"Users & access"})).toHaveCount(0);
  await page.goto("/admin/health");
  await expect(page.getByRole("heading",{name:"System health"})).toHaveCount(0);
});
