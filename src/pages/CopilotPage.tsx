import {useEffect,useRef,useState} from "react";
import {Bot,Send,User} from "lucide-react";
import {Button,Card} from "../components/ui";
import ErrorState from "../components/ErrorState";
import SimpleMarkdown from "../components/SimpleMarkdown";
import {sendCopilotMessage,CopilotError} from "../services/copilot";

type Msg={role:"user"|"assistant";text:string;tools?:string[]};
const SUGGESTIONS=["What needs my attention today?","Which critical incidents are still open?","Which compliance documents expire soon?","Are any shifts in the next 48 hours understaffed?","Who has pending leave requests?"];
const TOOL_LABELS:Record<string,string>={get_overview:"overview",list_open_incidents:"incidents",list_compliance_exceptions:"compliance",list_upcoming_shifts:"shifts",list_attendance_exceptions:"attendance",list_pending_leave:"leave"};

export default function CopilotPage(){
  const[messages,setMessages]=useState<Msg[]>([]);const[input,setInput]=useState("");const[busy,setBusy]=useState(false);const[error,setError]=useState("");const[conversationId,setConversationId]=useState<string|null>(null);
  const endRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{endRef.current?.scrollIntoView?.({behavior:"smooth"})},[messages,busy]);
  async function send(text:string){
    const message=text.trim();if(!message||busy)return;
    setError("");setInput("");setMessages(m=>[...m,{role:"user",text:message}]);setBusy(true);
    try{const r=await sendCopilotMessage(message,conversationId);setConversationId(r.conversationId);setMessages(m=>[...m,{role:"assistant",text:r.answer,tools:r.toolsUsed}])}
    catch(e){setError(e instanceof CopilotError?e.message:"Unable to reach the copilot.")}
    finally{setBusy(false)}
  }
  return <div className="mx-auto max-w-4xl space-y-6">
    <div><div className="flex items-center gap-2 text-sm font-semibold text-cyan-700"><Bot size={18}/>Vimba Copilot</div><h2 className="mt-1 text-3xl font-bold">Ask your operations</h2><p className="mt-2 text-sm text-slate-500">Read-only answers from your live data, limited to what your role can see. The copilot never changes records.</p></div>
    <Card className="flex min-h-[28rem] flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-5" aria-live="polite">
        {messages.length===0&&<div className="grid gap-2 sm:grid-cols-2">{SUGGESTIONS.map(s=><button key={s} type="button" onClick={()=>void send(s)} className="rounded-xl border border-slate-200 p-3 text-left text-sm hover:bg-slate-50">{s}</button>)}</div>}
        {messages.map((m,i)=><div key={i} className={"flex gap-3 "+(m.role==="user"?"justify-end":"")}>
          {m.role==="assistant"&&<div className="grid size-8 shrink-0 place-items-center rounded-lg bg-cyan-50 text-cyan-700"><Bot size={16}/></div>}
          <div className={"max-w-[85%] rounded-2xl px-4 py-2.5 "+(m.role==="user"?"bg-slate-900 text-sm text-white":"bg-slate-50")}>{m.role==="user"?m.text:<SimpleMarkdown text={m.text}/>}
            {m.tools&&m.tools.length>0&&<p className="mt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Checked: {[...new Set(m.tools.map(t=>TOOL_LABELS[t]??t))].join(", ")}</p>}</div>
          {m.role==="user"&&<div className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><User size={16}/></div>}
        </div>)}
        {busy&&<p className="text-sm text-slate-400">Checking your data…</p>}
        <div ref={endRef}/>
      </div>
      {error&&<div className="px-5"><ErrorState message={error}/></div>}
      <form onSubmit={e=>{e.preventDefault();void send(input)}} className="flex gap-2 border-t border-slate-100 p-4">
        <input aria-label="Ask the copilot" value={input} onChange={e=>setInput(e.target.value)} maxLength={2000} placeholder="Ask about incidents, shifts, compliance, attendance…" className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-cyan-500"/>
        <Button type="submit" disabled={busy||!input.trim()}><Send size={16}/>Send</Button>
      </form>
    </Card>
    <p className="text-xs leading-5 text-slate-400">Questions and the operational data needed to answer them are sent to the configured AI provider. Answers can be wrong — verify important figures on the source screens. The copilot does not advise on disciplinary or HR decisions.</p>
  </div>;
}
