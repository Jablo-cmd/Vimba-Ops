import {expect,test,type Page} from "@playwright/test";
import {mockBackend} from "./helpers";

const CORS={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"*"};

async function mockFunction(page:Page,handler:(body:Record<string,unknown>)=>{status?:number;body:unknown}){
  await page.route("https://e2e.supabase.co/functions/v1/ai-copilot",async route=>{
    const req=route.request();
    if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:CORS});
    const out=handler(req.postDataJSON() as Record<string,unknown>);
    return route.fulfill({status:out.status??200,contentType:"application/json",headers:CORS,body:JSON.stringify(out.body)});
  });
}

test("copilot answers a question and shows which data it checked",async({page})=>{
  await mockBackend(page);
  await mockFunction(page,b=>({body:{conversationId:"11111111-1111-4111-8111-111111111111",answer:`You asked: ${String(b.message)}\n\n- **2** open incidents`,toolsUsed:["get_overview"]}}));
  await page.goto("/copilot");
  await page.getByRole("button",{name:"What needs my attention today?"}).click();
  await expect(page.getByText("open incidents")).toBeVisible();
  await expect(page.getByText("Checked: overview")).toBeVisible();
});

test("copilot shows a clear message when the provider is not configured",async({page})=>{
  await mockBackend(page);
  await mockFunction(page,()=>({status:503,body:{error:"The AI provider is not configured for this workspace yet.",code:"provider_not_configured"}}));
  await page.goto("/copilot");
  await page.getByLabel("Ask the copilot").fill("hello");
  await page.getByRole("button",{name:"Send"}).click();
  await expect(page.getByText("not configured")).toBeVisible();
});

test("manager generates a draft briefing and approves it",async({page})=>{
  const{requests}=await mockBackend(page,{db:{ai_briefings:[]}});
  await mockFunction(page,()=>({body:{briefing:{id:"b1",briefing_date:"2026-12-12",status:"draft",headline:"Elevated posture",body:"## Overview\n- Pressure **40/100**",metrics:{},model_provider:"rules",model_name:"r",approved_at:null,created_at:"2026-12-12T06:00:00Z"}}}));
  await page.goto("/briefing");
  await page.getByRole("button",{name:"Generate today's briefing"}).click();
  await expect(page.getByRole("heading",{name:"Elevated posture"})).toBeVisible();
  await expect(page.getByText("Draft — not yet reviewed")).toBeVisible();
  await page.getByRole("button",{name:"Approve"}).click();
  await expect.poll(()=>requests.find(r=>r.method==="PATCH"&&r.table==="ai_briefings")?.body).toMatchObject({status:"approved"});
});

test("supervisors can read briefings but cannot approve",async({page})=>{
  await mockBackend(page,{role:"site_supervisor",db:{ai_briefings:[{id:"b1",briefing_date:"2026-12-12",status:"draft",headline:"Stable posture",body:"## Overview\n- ok",metrics:{},model_provider:"rules",model_name:"r",approved_at:null,created_at:"2026-12-12T06:00:00Z"}]}});
  await page.goto("/briefing");
  await expect(page.getByRole("heading",{name:"Stable posture"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Approve"})).toHaveCount(0);
});
