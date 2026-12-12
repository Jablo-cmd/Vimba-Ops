import type {ReactNode} from "react";

/** Minimal, safe Markdown renderer (headings, bullets, bold/italic, paragraphs). Never injects HTML. */
function inline(text:string):ReactNode[]{
  return text.split(/(\*\*[^*]+\*\*|_[^_]+_)/g).filter(Boolean).map((part,i)=>{
    if(part.startsWith("**")&&part.endsWith("**"))return <strong key={i}>{part.slice(2,-2)}</strong>;
    if(part.length>2&&part.startsWith("_")&&part.endsWith("_"))return <em key={i}>{part.slice(1,-1)}</em>;
    return part;
  });
}

export default function SimpleMarkdown({text}:{text:string}){
  const blocks:ReactNode[]=[];let bullets:string[]=[];
  const flush=()=>{if(bullets.length){const items=bullets;blocks.push(<ul key={"u"+blocks.length} className="my-2 list-disc space-y-1 pl-5">{items.map((b,i)=><li key={i}>{inline(b)}</li>)}</ul>);bullets=[]}};
  for(const raw of text.split("\n")){
    const line=raw.trimEnd();
    const bullet=/^\s*[-*•]\s+(.*)$/.exec(line);
    if(bullet){bullets.push(bullet[1]??"");continue}
    flush();
    const h=/^(#{1,4})\s+(.*)$/.exec(line);
    if(h){blocks.push(<h4 key={blocks.length} className="mt-4 text-sm font-bold text-slate-900">{inline(h[2]??"")}</h4>);continue}
    if(line.trim())blocks.push(<p key={blocks.length} className="my-2">{inline(line)}</p>);
  }
  flush();
  return <div className="text-sm leading-6 text-slate-700">{blocks}</div>;
}
