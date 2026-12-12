import {requireSupabase} from "../lib/supabase";
import {getMyProfile} from "./api";
import type {Row} from "./crud";

export const BUCKET="vimba-private-documents";
export const MAX_BYTES=10*1024*1024;
export const ALLOWED_TYPES=["application/pdf","image/jpeg","image/png","image/webp"] as const;
export const CATEGORIES=["employee","compliance","contract","site","incident","other"] as const;
export type DocCategory=typeof CATEGORIES[number];

export function validateUpload(file:{name:string;size:number;type:string}):string|null{
  if(!file.size)return "The file is empty.";
  if(file.size>MAX_BYTES)return "Files must be 10 MB or smaller.";
  if(!(ALLOWED_TYPES as readonly string[]).includes(file.type))return "Only PDF, JPEG, PNG or WebP files are allowed.";
  return null;
}
export function safeFileName(name:string):string{
  const cleaned=name.normalize("NFKD").replace(/[^\w.-]+/g,"_").replace(/^\.+/,"").slice(-80);
  return cleaned||"file";
}
export function buildStoragePath(tenantId:string,id:string,fileName:string):string{return `${tenantId}/${id}-${safeFileName(fileName)}`}

export async function listDocuments():Promise<Row[]>{
  const res=await requireSupabase().from("documents").select("id,title,category,storage_path,mime_type,size_bytes,created_at").order("created_at",{ascending:false}).limit(200);
  if(res.error)throw new Error("Unable to load documents.");
  return res.data??[];
}

export async function uploadDocument(file:File,title:string,category:DocCategory):Promise<void>{
  const problem=validateUpload(file);if(problem)throw new Error(problem);
  const cleanTitle=title.trim();if(!cleanTitle||cleanTitle.length>200)throw new Error("Enter a title (up to 200 characters).");
  const profile=await getMyProfile();if(!profile?.tenant_id)throw new Error("Your account is not linked to a tenant.");
  const db=requireSupabase();
  const path=buildStoragePath(profile.tenant_id,crypto.randomUUID(),file.name);
  const up=await db.storage.from(BUCKET).upload(path,file,{contentType:file.type,upsert:false});
  if(up.error)throw new Error("Upload failed. You may not have permission to upload documents.");
  const ins=await db.from("documents").insert({tenant_id:profile.tenant_id,title:cleanTitle,category,storage_path:path,mime_type:file.type,size_bytes:file.size});
  if(ins.error){await db.storage.from(BUCKET).remove([path]);throw new Error("Unable to save the document record.")}
}

export async function documentUrl(path:string):Promise<string>{
  const res=await requireSupabase().storage.from(BUCKET).createSignedUrl(path,60);
  if(res.error||!res.data?.signedUrl)throw new Error("Unable to open the document.");
  return res.data.signedUrl;
}

export async function deleteDocument(id:string,path:string):Promise<void>{
  const db=requireSupabase();
  const rm=await db.storage.from(BUCKET).remove([path]);
  if(rm.error)throw new Error("Unable to delete the file.");
  const del=await db.from("documents").delete().eq("id",id);
  if(del.error)throw new Error("Unable to delete the record.");
}
