import type {Page,Route} from "@playwright/test";

export const USER={id:"11111111-1111-4111-8111-111111111111",email:"admin@example.com",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{},created_at:"2026-01-01T00:00:00Z"};
export const TENANT="00000000-0000-4000-8000-000000000001";

function profile(role:string){return {id:"22222222-2222-4222-8222-222222222222",user_id:USER.id,tenant_id:TENANT,client_id:null,full_name:"E2E Admin",role,status:"active",employee_id:null}}

/** Mocks Supabase Auth + PostgREST. `db` maps table name to an in-memory row array. */
export async function mockBackend(page:Page,opts:{role?:string;db?:Record<string,Record<string,unknown>[]>}={}){
  const db=opts.db??{};
  const requests:{method:string;table:string;body:unknown}[]=[];
  const now=Math.floor(Date.now()/1000);
  const session={access_token:"e2e.token.sig",refresh_token:"r",expires_in:3600,expires_at:now+3600,token_type:"bearer",user:USER};
  await page.addInitScript(s=>{localStorage.setItem("sb-e2e-auth-token",JSON.stringify(s))},session);

  await page.route("https://e2e.supabase.co/**",async(route:Route)=>{
    const req=route.request();const url=new URL(req.url());
    const json=(body:unknown,status=200,headers:Record<string,string>={})=>route.fulfill({status,contentType:"application/json",headers:{"access-control-allow-origin":"*","access-control-expose-headers":"content-range",...headers},body:JSON.stringify(body)});
    if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"*"}});
    if(url.pathname.startsWith("/auth/v1/user"))return json(USER);
    if(url.pathname.startsWith("/auth/v1/"))return json(session);
    const m=/^\/rest\/v1\/([a-z_]+)/.exec(url.pathname);
    if(!m)return json({});
    const table=m[1];
    const single=(req.headers().accept??"").includes("vnd.pgrst.object");
    if(req.method()==="GET"||req.method()==="HEAD"){
      if(table==="profiles"&&(single||url.searchParams.has("user_id")||!db.profiles))return json(single?profile(opts.role??"administrator"):[profile(opts.role??"administrator")]);
      const rows=db[table]??[];
      return json(single?rows[0]??null:rows,200,{"content-range":`0-${Math.max(rows.length-1,0)}/${rows.length}`});
    }
    const body=req.postDataJSON() as Record<string,unknown>|null;
    requests.push({method:req.method(),table,body});
    if(req.method()==="POST"){const row={id:crypto.randomUUID(),created_at:new Date().toISOString(),...body};(db[table]??=[]).unshift(row);return json(single?row:[row],201);}
    if(req.method()==="PATCH"){const row={...(db[table]?.[0]??{}),...body};return json(single?row:[row]);}
    return json({},204);
  });
  return {requests,db};
}
