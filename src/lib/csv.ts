/** RFC 4180 CSV with spreadsheet formula-injection neutralisation (cells beginning = + - @ TAB CR are prefixed with an apostrophe). */
export function csvCell(value:unknown):string{
  if(value===null||value===undefined)return "";
  let s=value instanceof Date?value.toISOString():String(value);
  if(/^[=+\-@\t\r]/.test(s))s="'"+s;
  return /[",\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;
}
export function toCsv<T extends Record<string,unknown>>(rows:T[],columns:{key:keyof T&string;label:string}[]):string{
  const head=columns.map(c=>csvCell(c.label)).join(",");
  const body=rows.map(r=>columns.map(c=>csvCell(r[c.key])).join(","));
  return [head,...body].join("\r\n")+"\r\n";
}
export function downloadCsv(filename:string,csv:string){
  const url=URL.createObjectURL(new Blob(["﻿"+csv],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");a.href=url;a.download=filename.replace(/[^\w.-]/g,"_");document.body.append(a);a.click();a.remove();URL.revokeObjectURL(url);
}
