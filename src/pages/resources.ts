import type {ResourceConfig} from "../components/ResourceManager";
import {ADMIN_ROLES} from "../services/crud";

const OPS=["platform_owner","super_administrator","administrator","operations_manager","area_manager"] as const;
const OPS_SUP=[...OPS,"site_supervisor"] as const;

export const resourceConfigs={
  clients:{eyebrow:"Operations",title:"Clients",description:"Customer organisations, account numbers and service relationships.",table:"clients",select:"id,name,account_number,status,created_at",
    columns:[{key:"name",label:"Name"},{key:"account_number",label:"Account no."},{key:"status",label:"Status",kind:"badge"}],
    fields:[{name:"name",label:"Client name",required:true},{name:"account_number",label:"Account number"},{name:"status",label:"Status",type:"select",options:["active","inactive","suspended"],defaultValue:"active",required:true}],
    writeRoles:OPS,deleteRoles:ADMIN_ROLES},
  sites:{eyebrow:"Operations",title:"Sites",description:"Client locations and their operating requirements.",table:"sites",select:"id,name,client_id,city,operating_hours,status,created_at",
    columns:[{key:"name",label:"Site"},{key:"client_id",label:"Client",lookup:"x"},{key:"city",label:"City"},{key:"operating_hours",label:"Hours"},{key:"status",label:"Status",kind:"badge"}],
    fields:[{name:"name",label:"Site name",required:true},{name:"client_id",label:"Client",type:"lookup",lookup:{table:"clients",label:"name"}},{name:"city",label:"City"},{name:"operating_hours",label:"Operating hours"},{name:"status",label:"Status",type:"select",options:["active","inactive","suspended"],defaultValue:"active",required:true}],
    writeRoles:OPS,deleteRoles:ADMIN_ROLES},
  posts:{eyebrow:"Operations",title:"Posts",description:"Staffed posts within each site, used when building shifts.",table:"posts",select:"id,name,site_id,status,created_at",
    columns:[{key:"name",label:"Post"},{key:"site_id",label:"Site",lookup:"x"},{key:"status",label:"Status",kind:"badge"}],
    fields:[{name:"name",label:"Post name",required:true},{name:"site_id",label:"Site",type:"lookup",lookup:{table:"sites",label:"name"},required:true},{name:"status",label:"Status",type:"select",options:["active","inactive"],defaultValue:"active",required:true}],
    writeRoles:OPS_SUP,deleteRoles:ADMIN_ROLES},
  workforce:{eyebrow:"People",title:"Workforce",description:"Guard and employee records, deployment and employment status.",table:"employees",select:"id,employee_number,full_name,rank,employment_status,site_id,created_at",
    columns:[{key:"employee_number",label:"Employee no."},{key:"full_name",label:"Name"},{key:"rank",label:"Rank"},{key:"site_id",label:"Site",lookup:"x"},{key:"employment_status",label:"Status",kind:"badge"}],
    fields:[{name:"employee_number",label:"Employee number",required:true},{name:"full_name",label:"Full name",required:true},{name:"rank",label:"Rank"},{name:"site_id",label:"Assigned site",type:"lookup",lookup:{table:"sites",label:"name"}},{name:"employment_status",label:"Status",type:"select",options:["active","on_leave","suspended","terminated"],defaultValue:"active",required:true}],
    writeRoles:[...OPS,"hr"],deleteRoles:ADMIN_ROLES},
  inventory:{eyebrow:"Assets",title:"Inventory",description:"Equipment, uniforms, radios and vehicles with status tracking.",table:"assets",select:"id,asset_number,name,category,status,created_at",
    columns:[{key:"asset_number",label:"Asset no."},{key:"name",label:"Name"},{key:"category",label:"Category"},{key:"status",label:"Status",kind:"badge"}],
    fields:[{name:"asset_number",label:"Asset number",required:true},{name:"name",label:"Name",required:true},{name:"category",label:"Category",type:"select",options:["radio","uniform","vehicle","torch","body_camera","other"]},{name:"status",label:"Status",type:"select",options:["active","in_maintenance","lost","retired"],defaultValue:"active",required:true}],
    writeRoles:OPS_SUP,deleteRoles:ADMIN_ROLES},
  compliance:{eyebrow:"Governance",title:"Compliance",description:"Licences, certificates and expiry tracking. Status is calculated from the expiry date.",table:"compliance_items",select:"id,subject_name,document_type,status,expiry_date,created_at",orderBy:"expiry_date",
    columns:[{key:"subject_name",label:"Subject"},{key:"document_type",label:"Document"},{key:"expiry_date",label:"Expires"},{key:"status",label:"Status",kind:"badge"}],
    fields:[{name:"subject_name",label:"Subject (person / vehicle / site)",required:true},{name:"document_type",label:"Document type",required:true},{name:"expiry_date",label:"Expiry date",type:"date"}],
    writeRoles:[...OPS,"compliance","hr"],deleteRoles:ADMIN_ROLES},
  reports:{eyebrow:"Control",title:"Reports",description:"Saved report definitions. Open any operational page and use Export CSV for data extracts.",table:"saved_reports",select:"id,name,report_type,created_at",
    columns:[{key:"name",label:"Report"},{key:"report_type",label:"Type"},{key:"created_at",label:"Created",kind:"datetime"}],
    fields:[{name:"name",label:"Report name",required:true},{name:"report_type",label:"Report type",type:"select",options:["attendance","incidents","compliance","roster","inventory","sla"],required:true}],
    writeRoles:[...OPS,"finance","compliance","hr"],deleteRoles:ADMIN_ROLES},
  shifts:{eyebrow:"Workforce scheduling",title:"Rostering",description:"Plan shifts per post and assign guards. Overlapping assignments are rejected by the database.",table:"shifts",select:"id,site_id,post_id,starts_at,ends_at,status,required_staff,created_at",orderBy:"starts_at",
    columns:[{key:"site_id",label:"Site",lookup:"x"},{key:"post_id",label:"Post",lookup:"x"},{key:"starts_at",label:"Starts",kind:"datetime"},{key:"ends_at",label:"Ends",kind:"datetime"},{key:"required_staff",label:"Staff"},{key:"status",label:"Status",kind:"badge"}],
    fields:[{name:"site_id",label:"Site",type:"lookup",lookup:{table:"sites",label:"name"},required:true},{name:"post_id",label:"Post",type:"lookup",lookup:{table:"posts",label:"name"}},{name:"starts_at",label:"Starts",type:"datetime",required:true},{name:"ends_at",label:"Ends",type:"datetime",required:true},{name:"required_staff",label:"Required staff",type:"number",defaultValue:"1",required:true},{name:"status",label:"Status",type:"select",options:["planned","confirmed","completed","cancelled"],defaultValue:"planned",required:true}],
    writeRoles:OPS_SUP},
  patrol_routes:{eyebrow:"Field assurance",title:"Patrol routes",description:"Define routes per site. Guards start and complete patrol runs below.",table:"patrol_routes",select:"id,name,site_id,status,created_at",
    columns:[{key:"name",label:"Route"},{key:"site_id",label:"Site",lookup:"x"},{key:"status",label:"Status",kind:"badge"}],
    fields:[{name:"name",label:"Route name",required:true},{name:"site_id",label:"Site",type:"lookup",lookup:{table:"sites",label:"name"},required:true},{name:"status",label:"Status",type:"select",options:["active","inactive"],defaultValue:"active",required:true}],
    writeRoles:OPS_SUP,deleteRoles:ADMIN_ROLES},
  patrol_checkpoints:{eyebrow:"Field assurance",title:"Checkpoints",description:"Scan points along each route. Guards enter or scan the checkpoint code during a patrol.",table:"patrol_checkpoints",select:"id,route_id,name,sequence,code,status,created_at",orderBy:"sequence",
    columns:[{key:"route_id",label:"Route",lookup:"x"},{key:"sequence",label:"#"},{key:"name",label:"Checkpoint"},{key:"code",label:"Code"},{key:"status",label:"Status",kind:"badge"}],
    fields:[{name:"route_id",label:"Route",type:"lookup",lookup:{table:"patrol_routes",label:"name"},required:true},{name:"name",label:"Checkpoint name",required:true},{name:"sequence",label:"Order on route",type:"number",defaultValue:"1",required:true},{name:"code",label:"Scan code (QR / NFC / typed)",required:true,max:64},{name:"status",label:"Status",type:"select",options:["active","inactive"],defaultValue:"active",required:true}],
    writeRoles:OPS_SUP,deleteRoles:ADMIN_ROLES},
  leave_types:{eyebrow:"Workforce management",title:"Leave types",description:"Leave categories available to staff.",table:"leave_types",select:"id,name,code,status,created_at",
    columns:[{key:"name",label:"Name"},{key:"code",label:"Code"},{key:"status",label:"Status",kind:"badge"}],
    fields:[{name:"name",label:"Name",required:true},{name:"code",label:"Code"},{name:"status",label:"Status",type:"select",options:["active","inactive"],defaultValue:"active",required:true}],
    writeRoles:[...OPS,"hr"],deleteRoles:ADMIN_ROLES},
} satisfies Record<string,ResourceConfig>;

export type ResourceKind=keyof typeof resourceConfigs;
