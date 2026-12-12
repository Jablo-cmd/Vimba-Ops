/** CSV export helpers. Cells beginning with a formula character are prefixed to prevent spreadsheet injection. */
export type CsvColumn = {key:string;label:string};

export function csvCell(value:unknown):string{
  if(value===null||value===undefined)return "";
  let text=typeof value==="object"?JSON.stringify(value):String(value);
  if(/^[=+\-@\t\r]/.test(text))text="'"+text;
  return /[",\n\r]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;
}

export function toCsv(rows:Record<string,unknown>[],columns:CsvColumn[]):string{
  const header=columns.map(c=>csvCell(c.label)).join(",");
  const body=rows.map(r=>columns.map(c=>csvCell(r[c.key])).join(","));
  return [header,...body].join("\r\n")+"\r\n";
}

export function downloadCsv(filename:string,csv:string){
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");
  a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
  URL.revokeObjectURL(url);
}
