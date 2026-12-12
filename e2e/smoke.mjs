// Browser smoke test of the production build WITHOUT a backend: proves the app boots, serves the login screen, redirects
// protected routes to login, and logs no uncaught errors. It does NOT test any authenticated workflow (those need a live Supabase).
// Usage: npm run build && node e2e/smoke.mjs   (uses the preinstalled Playwright/Chromium)
import {createRequire} from "node:module";
import {spawn} from "node:child_process";
const require=createRequire(import.meta.url);
const {chromium}=require("playwright");
const server=spawn("npx",["vite","preview","--port","4173"],{stdio:"ignore"});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let failed=0;const check=(name,ok)=>{console.log((ok?"PASS ":"FAIL ")+name);if(!ok)failed++};
try{
  for(let i=0;i<30;i++){try{if((await fetch("http://127.0.0.1:4173/")).ok)break}catch{}await wait(500)}
  const browser=await chromium.launch();const page=await browser.newPage();const errors=[];
  page.on("pageerror",e=>errors.push(String(e)));
  await page.goto("http://127.0.0.1:4173/");await page.waitForLoadState("networkidle");
  check("renders without uncaught errors",errors.length===0);
  for(const path of ["/","/incidents","/patrols","/users","/audit"]){
    await page.goto("http://127.0.0.1:4173"+path);await page.waitForLoadState("networkidle");
    check(`protected route ${path} does not expose app content when signed out`,!(await page.locator("nav[aria-label='Primary navigation']").count()));
  }
  const body=(await page.locator("body").innerText()).toLowerCase();
  check("sign-in or configuration message is shown",/sign in|log in|configur/.test(body));
  check("no uncaught errors after navigation",errors.length===0);
  await browser.close();
}finally{server.kill()}
process.exit(failed?1:0);
