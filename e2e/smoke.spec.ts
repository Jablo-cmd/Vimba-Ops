import {expect,test} from "@playwright/test";
import {mockBackend,TENANT} from "./helpers";

test("signed-in administrator can add a client and export CSV",async({page})=>{
  const{requests}=await mockBackend(page,{db:{clients:[{id:"c1",name:"Existing Client",account_number:"A1",status:"active",created_at:"2026-01-01T00:00:00Z"}]}});
  await page.goto("/clients");
  await expect(page.getByRole("heading",{name:"Clients"})).toBeVisible();
  await expect(page.getByText("Existing Client")).toBeVisible();

  await page.getByRole("button",{name:"Add"}).click();
  await page.getByLabel("Client name *").fill("Acme Security");
  await page.getByRole("button",{name:"Save"}).click();
  await expect(page.getByText("Acme Security")).toBeVisible();
  expect(requests.find(r=>r.method==="POST"&&r.table==="clients")?.body).toMatchObject({name:"Acme Security",tenant_id:TENANT});

  const download=page.waitForEvent("download");
  await page.getByRole("button",{name:"Export CSV"}).click();
  expect((await download).suggestedFilename()).toMatch(/^clients-\d{4}-\d{2}-\d{2}\.csv$/);
});

test("search filters the list",async({page})=>{
  await mockBackend(page,{db:{clients:[{id:"1",name:"Alpha",status:"active"},{id:"2",name:"Bravo",status:"active"}]}});
  await page.goto("/clients");
  await page.getByLabel("Search").fill("brav");
  await expect(page.getByText("Bravo")).toBeVisible();
  await expect(page.getByText("Alpha")).toHaveCount(0);
});

test("guards cannot see management routes",async({page})=>{
  await mockBackend(page,{role:"guard"});
  await page.goto("/clients");
  await expect(page.getByRole("button",{name:"Add"})).toHaveCount(0);
  await expect(page.getByRole("heading",{name:"Clients"})).toHaveCount(0);
});
