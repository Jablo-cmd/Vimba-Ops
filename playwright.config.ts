import {defineConfig} from "@playwright/test";

export default defineConfig({
  testDir:"e2e",
  timeout:30_000,
  retries:0,
  reporter:[["list"]],
  use:{
    baseURL:"http://127.0.0.1:5173",
    trace:"off",
    launchOptions:{executablePath:process.env.PW_CHROMIUM_PATH??undefined,args:["--no-sandbox"]},
  },
  webServer:{
    command:"npx vite",
    url:"http://127.0.0.1:5173",
    reuseExistingServer:true,
    env:{VITE_SUPABASE_URL:"https://e2e.supabase.co",VITE_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_e2e"},
  },
});
