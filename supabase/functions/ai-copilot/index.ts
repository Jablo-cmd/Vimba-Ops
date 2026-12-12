import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@1.20.0";
import {
  BRIEFING_SYSTEM_PROMPT, COPILOT_SYSTEM_PROMPT, REPORT_SYSTEM_PROMPT, parseChatInput, parseReportInput, pressureScore,
  ruleBasedBriefing, ruleBasedReport, type ReportData, type Snapshot,
} from "../_shared/briefing.ts";
import { bucketDaily, detectAnomaly, type Anomaly } from "../_shared/anomaly.ts";

const INTERNAL_ROLES = new Set(["platform_owner","super_administrator","administrator","operations_manager","area_manager","site_supervisor","hr","finance","compliance"]);
const MODEL = Deno.env.get("AI_MODEL") ?? "claude-opus-5-5";
const MAX_TOOL_ROUNDS = 6;
const HOURLY_MESSAGE_LIMIT = 60;
const BETAS = ["server-side-fallback-2026-07-01"];

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// deno-lint-ignore no-explicit-any
type Db = any;
const OPEN = ["open", "under_review", "escalated"];

async function buildSnapshot(db: Db): Promise<Snapshot> {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const in48 = new Date(now.getTime() + 48 * 3600_000).toISOString();
  const [sites, employees, onDuty, incidents, compliance, attendanceEx, shifts, leave] = await Promise.all([
    db.from("sites").select("id,name,status").eq("status", "active").limit(500),
    db.from("employees").select("id,site_id,employment_status").eq("employment_status", "active").limit(2000),
    db.from("attendance").select("id", { count: "exact", head: true }).eq("attendance_date", today).eq("status", "on_duty"),
    db.from("incidents").select("title,severity,status,site_id,occurred_at").in("status", OPEN).order("occurred_at", { ascending: false }).limit(50),
    db.from("compliance_items").select("subject_name,document_type,status,expiry_date").in("status", ["expired", "expiring"]).order("expiry_date").limit(50),
    db.from("attendance").select("id", { count: "exact", head: true }).eq("attendance_date", today).in("status", ["absent", "late"]),
    db.from("shifts").select("id,required_staff,status,shift_assignments(count)").gte("starts_at", now.toISOString()).lte("starts_at", in48).neq("status", "cancelled").limit(500),
    db.from("leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  const err = [sites, employees, onDuty, incidents, compliance, attendanceEx, shifts, leave].find((x) => x.error);
  if (err) throw new Error("Unable to collect operational data");
  const siteRows = sites.data ?? [];
  const siteName = new Map<string, string>(siteRows.map((s: { id: string; name: string }) => [s.id, s.name]));
  const staffed = new Set((employees.data ?? []).filter((e: { site_id: string | null }) => e.site_id).map((e: { site_id: string }) => e.site_id));
  const unstaffed = siteRows.filter((s: { id: string }) => !staffed.has(s.id)).map((s: { name: string }) => s.name);
  const uncovered = (shifts.data ?? []).filter((s: { required_staff: number; shift_assignments: { count: number }[] }) => (s.shift_assignments?.[0]?.count ?? 0) < s.required_staff).length;
  const inc = incidents.data ?? [];
  return {
    generatedAt: now.toISOString(),
    counts: {
      activeSites: siteRows.length,
      activeEmployees: (employees.data ?? []).length,
      onDutyToday: onDuty.count ?? 0,
      openIncidents: inc.length,
      criticalOpenIncidents: inc.filter((i: { severity: string }) => i.severity === "critical").length,
      complianceExceptions: (compliance.data ?? []).length,
      attendanceExceptionsToday: attendanceEx.count ?? 0,
      uncoveredShiftsNext48h: uncovered,
      unstaffedSites: unstaffed.length,
      pendingLeave: leave.count ?? 0,
    },
    openIncidents: inc.slice(0, 15).map((i: { title: string; severity: string; status: string; site_id: string | null; occurred_at: string }) => ({
      title: i.title, severity: i.severity, status: i.status, site: i.site_id ? siteName.get(i.site_id) : undefined, occurredAt: i.occurred_at,
    })),
    complianceExceptions: (compliance.data ?? []).slice(0, 15).map((c: { subject_name: string; document_type: string; status: string; expiry_date: string | null }) => ({
      subject: c.subject_name, document: c.document_type, status: c.status, expiry: c.expiry_date,
    })),
    unstaffedSites: unstaffed.slice(0, 15),
  };
}


async function buildReportData(db: Db, reportType: ReportData["reportType"], days: number): Promise<ReportData> {
  const end = new Date(); const start = new Date(end.getTime() - days * 86400_000);
  const s = start.toISOString(); const sDate = s.slice(0, 10);
  const [sites, incidents, attendance, compliance, patrols, shifts, leave] = await Promise.all([
    db.from("sites").select("id,name").limit(500),
    db.from("incidents").select("title,severity,status,site_id,occurred_at").gte("occurred_at", s).order("occurred_at", { ascending: false }).limit(500),
    db.from("attendance").select("status").gte("attendance_date", sDate).limit(5000),
    db.from("compliance_items").select("subject_name,document_type,status,expiry_date").in("status", ["expired", "expiring"]).order("expiry_date").limit(50),
    db.from("patrol_runs").select("status").gte("created_at", s).limit(5000),
    db.from("shifts").select("required_staff,shift_assignments(count)").gte("starts_at", s).lte("starts_at", end.toISOString()).neq("status", "cancelled").limit(2000),
    db.from("leave_requests").select("status").gte("created_at", s).limit(2000),
  ]);
  if ([sites, incidents, attendance, compliance, patrols, shifts, leave].some((x) => x.error)) throw new Error("Unable to collect operational data");
  const siteName = new Map<string, string>((sites.data ?? []).map((x: { id: string; name: string }) => [x.id, x.name]));
  const tally = (rows: { [k: string]: string }[], key: string) => rows.reduce((m: Record<string, number>, r) => { m[r[key]] = (m[r[key]] ?? 0) + 1; return m; }, {});
  const inc = incidents.data ?? []; const att = attendance.data ?? []; const pat = patrols.data ?? []; const lv = leave.data ?? [];
  const rank: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };
  return {
    reportType, periodStart: sDate, periodEnd: end.toISOString().slice(0, 10), days,
    incidents: {
      total: inc.length, bySeverity: tally(inc, "severity"), byStatus: tally(inc, "status"),
      top: [...inc].sort((a: { severity: string }, b: { severity: string }) => (rank[b.severity] ?? 0) - (rank[a.severity] ?? 0)).slice(0, 15)
        .map((i: { title: string; severity: string; status: string; site_id: string | null; occurred_at: string }) => ({ title: i.title, severity: i.severity, status: i.status, site: i.site_id ? siteName.get(i.site_id) : undefined, occurredAt: i.occurred_at })),
    },
    attendance: { records: att.length, late: att.filter((a: { status: string }) => a.status === "late").length, absent: att.filter((a: { status: string }) => a.status === "absent").length, completed: att.filter((a: { status: string }) => a.status === "completed").length },
    compliance: { exceptions: (compliance.data ?? []).slice(0, 25).map((c: { subject_name: string; document_type: string; status: string; expiry_date: string | null }) => ({ subject: c.subject_name, document: c.document_type, status: c.status, expiry: c.expiry_date })) },
    patrols: { completed: pat.filter((p: { status: string }) => p.status === "completed").length, inProgress: pat.filter((p: { status: string }) => p.status === "in_progress").length },
    shifts: { total: (shifts.data ?? []).length, uncovered: (shifts.data ?? []).filter((x: { required_staff: number; shift_assignments: { count: number }[] }) => (x.shift_assignments?.[0]?.count ?? 0) < x.required_staff).length },
    leave: { pending: lv.filter((l: { status: string }) => l.status === "pending").length, approved: lv.filter((l: { status: string }) => l.status === "approved").length, rejected: lv.filter((l: { status: string }) => l.status === "rejected").length },
  };
}

async function detectAnomalies(db: Db): Promise<{ anomalies: Anomaly[]; windowDays: number }> {
  const windowDays = 42; const since = new Date(Date.now() - windowDays * 86400_000).toISOString();
  const [incidents, attendance, patrols] = await Promise.all([
    db.from("incidents").select("occurred_at").gte("occurred_at", since).limit(10000),
    db.from("attendance").select("attendance_date,status").in("status", ["late", "absent"]).gte("attendance_date", since.slice(0, 10)).limit(10000),
    db.from("patrol_runs").select("created_at").eq("status", "completed").gte("created_at", since).limit(10000),
  ]);
  if ([incidents, attendance, patrols].some((x) => x.error)) throw new Error("Unable to collect operational data");
  const series = [
    { label: "Incidents per day", days: bucketDaily((incidents.data ?? []).map((r: { occurred_at: string }) => r.occurred_at), windowDays) },
    { label: "Late or absent attendance per day", days: bucketDaily((attendance.data ?? []).map((r: { attendance_date: string }) => r.attendance_date), windowDays) },
    { label: "Completed patrols per day", days: bucketDaily((patrols.data ?? []).map((r: { created_at: string }) => r.created_at), windowDays) },
  ];
  return { anomalies: series.map((x) => detectAnomaly(x)).filter((x): x is Anomaly => x !== null), windowDays };
}

/* ---- Copilot tools: read-only, executed with the caller's JWT so RLS applies ---- */
const tools: Anthropic.Beta.BetaTool[] = [
  { name: "get_overview", description: "Headline operational counts: active sites and staff, on duty today, open and critical incidents, compliance exceptions, attendance exceptions, uncovered shifts in the next 48 hours, unstaffed sites, pending leave.", strict: true, input_schema: { type: "object" as const, properties: {}, additionalProperties: false } },
  { name: "list_open_incidents", description: "Open, under-review and escalated incidents, newest first.", strict: true, input_schema: { type: "object" as const, properties: { severity: { type: "string", enum: ["any", "low", "medium", "high", "critical"] }, limit: { type: "integer", minimum: 1, maximum: 25 } }, required: ["severity", "limit"], additionalProperties: false } },
  { name: "list_compliance_exceptions", description: "Compliance items that are expired or expiring soon, earliest expiry first.", strict: true, input_schema: { type: "object" as const, properties: { limit: { type: "integer", minimum: 1, maximum: 25 } }, required: ["limit"], additionalProperties: false } },
  { name: "list_upcoming_shifts", description: "Shifts starting within the next N hours with required versus assigned staff and site name.", strict: true, input_schema: { type: "object" as const, properties: { hours: { type: "integer", minimum: 1, maximum: 168 } }, required: ["hours"], additionalProperties: false } },
  { name: "list_attendance_exceptions", description: "Late or absent attendance records in the last N days (employee numbers only, no names).", strict: true, input_schema: { type: "object" as const, properties: { days: { type: "integer", minimum: 1, maximum: 30 } }, required: ["days"], additionalProperties: false } },
  { name: "list_pending_leave", description: "Leave requests awaiting a decision (employee numbers only).", strict: true, input_schema: { type: "object" as const, properties: {}, additionalProperties: false } },
];

async function runTool(db: Db, name: string, input: Record<string, unknown>): Promise<unknown> {
  const num = (v: unknown, d: number, max: number) => Math.max(1, Math.min(max, Number.isInteger(v) ? Number(v) : d));
  switch (name) {
    case "get_overview": { const s = await buildSnapshot(db); return s.counts; }
    case "list_open_incidents": {
      let q = db.from("incidents").select("title,severity,status,occurred_at,sites(name)").in("status", OPEN).order("occurred_at", { ascending: false }).limit(num(input.limit, 10, 25));
      if (typeof input.severity === "string" && input.severity !== "any") q = q.eq("severity", input.severity);
      const { data, error } = await q; if (error) throw error; return data;
    }
    case "list_compliance_exceptions": {
      const { data, error } = await db.from("compliance_items").select("subject_name,document_type,status,expiry_date").in("status", ["expired", "expiring"]).order("expiry_date").limit(num(input.limit, 10, 25)); if (error) throw error; return data;
    }
    case "list_upcoming_shifts": {
      const hours = num(input.hours, 48, 168); const now = new Date();
      const { data, error } = await db.from("shifts").select("starts_at,ends_at,status,required_staff,sites(name),posts(name),shift_assignments(count)").gte("starts_at", now.toISOString()).lte("starts_at", new Date(now.getTime() + hours * 3600_000).toISOString()).order("starts_at").limit(50);
      if (error) throw error;
      return (data ?? []).map((s: Record<string, unknown> & { shift_assignments?: { count: number }[] }) => ({ ...s, assigned: s.shift_assignments?.[0]?.count ?? 0, shift_assignments: undefined }));
    }
    case "list_attendance_exceptions": {
      const since = new Date(Date.now() - num(input.days, 7, 30) * 86400_000).toISOString().slice(0, 10);
      const { data, error } = await db.from("attendance").select("attendance_date,status,exception_reason,employees(employee_number)").in("status", ["absent", "late"]).gte("attendance_date", since).order("attendance_date", { ascending: false }).limit(50); if (error) throw error; return data;
    }
    case "list_pending_leave": {
      const { data, error } = await db.from("leave_requests").select("start_date,end_date,employees(employee_number),leave_types(name)").eq("status", "pending").order("start_date").limit(50); if (error) throw error; return data;
    }
    default: throw new Error("Unknown tool");
  }
}

function anthropic(): Anthropic | null {
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  return apiKey ? new Anthropic({ apiKey }) : null;
}

// deno-lint-ignore no-explicit-any
const textOf = (content: any[]) => content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

  let key = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
  try { if (!key) key = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default ?? ""; } catch { return json({ error: "Supabase key configuration is invalid" }, 500); }
  if (!key) key = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!key) return json({ error: "Function configuration is incomplete" }, 500);

  const db: Db = createClient(Deno.env.get("SUPABASE_URL")!, key, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: userError } = await db.auth.getUser(authHeader.slice(7));
  if (userError || !userData.user) return json({ error: "Authentication required" }, 401);
  const userId = userData.user.id as string;
  const { data: profile } = await db.from("profiles").select("tenant_id,role,status").eq("user_id", userId).maybeSingle();
  if (!profile || profile.status !== "active" || !INTERNAL_ROLES.has(String(profile.role)) || !profile.tenant_id) return json({ error: "An active internal tenant profile is required" }, 403);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const client = anthropic();

  if (body.action === "briefing" || body.action === "report") {
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await db.from("ai_briefings").select("id", { count: "exact", head: true }).eq("generated_by", userId).gte("created_at", since);
    if ((count ?? 0) >= 20) return json({ error: "Generation limit reached (20 per hour). Try again later.", code: "rate_limited" }, 429);
  }

  /* ---------- Daily briefing ---------- */
  if (body.action === "briefing") {
    let snapshot: Snapshot;
    try { snapshot = await buildSnapshot(db); } catch { return json({ error: "Unable to collect operational data" }, 500); }
    let headline = ""; let md = ""; let provider = "rules"; let model = "vimba-briefing-rules-v1";
    if (client) {
      try {
        // deno-lint-ignore no-explicit-any
        const res: any = await client.beta.messages.create({
          model: MODEL, max_tokens: 4000, betas: BETAS, fallbacks: "default",
          output_config: { effort: "low" },
          system: BRIEFING_SYSTEM_PROMPT,
          messages: [{ role: "user", content: "Operational snapshot (JSON):\n" + JSON.stringify(snapshot) }],
        });
        const text = res.stop_reason === "refusal" ? "" : textOf(res.content);
        if (text) {
          md = text; provider = "anthropic"; model = res.model ?? MODEL;
          headline = (text.split("\n").find((l: string) => l.trim() && !l.startsWith("#")) ?? "Daily briefing").replace(/[*_`]/g, "").slice(0, 160);
        }
      } catch (e) { console.error("briefing provider error", e instanceof Error ? e.message : e); }
    }
    if (!md) { const r = ruleBasedBriefing(snapshot); headline = r.headline; md = r.body; }
    const { data, error } = await db.from("ai_briefings").insert({
      tenant_id: profile.tenant_id, briefing_date: new Date().toISOString().slice(0, 10), status: "draft",
      headline, body: md, metrics: { ...snapshot.counts, pressure: pressureScore(snapshot.counts) },
      model_provider: provider, model_name: model, generated_by: userId,
    }).select("id,briefing_date,status,headline,body,metrics,model_provider,model_name,created_at").single();
    if (error) return json({ error: "Unable to save briefing" }, 500);
    return json({ briefing: data });
  }

  /* ---------- AI-assisted reports ---------- */
  if (body.action === "report") {
    const input = parseReportInput(body);
    if ("error" in input) return json({ error: input.error }, 400);
    let data: ReportData;
    try { data = await buildReportData(db, input.reportType, input.days); } catch { return json({ error: "Unable to collect operational data" }, 500); }
    let headline = ""; let md = ""; let provider = "rules"; let model = "vimba-report-rules-v1";
    if (client) {
      try {
        // deno-lint-ignore no-explicit-any
        const res: any = await client.beta.messages.create({
          model: MODEL, max_tokens: 6000, betas: BETAS, fallbacks: "default", output_config: { effort: "low" },
          system: REPORT_SYSTEM_PROMPT,
          messages: [{ role: "user", content: `Report type: ${input.reportType}\nData (JSON):\n` + JSON.stringify(data) }],
        });
        const text = res.stop_reason === "refusal" ? "" : textOf(res.content);
        if (text) { md = text; provider = "anthropic"; model = res.model ?? MODEL; headline = ruleBasedReport(data).headline; }
      } catch (e) { console.error("report provider error", e instanceof Error ? e.message : e); }
    }
    if (!md) { const r = ruleBasedReport(data); headline = r.headline; md = r.body; }
    const { data: row, error } = await db.from("ai_briefings").insert({
      tenant_id: profile.tenant_id, kind: "report", report_type: input.reportType, period_start: data.periodStart, period_end: data.periodEnd,
      briefing_date: data.periodEnd, status: "draft", headline, body: md, metrics: { incidents: data.incidents.total, compliance: data.compliance.exceptions.length, patrols: data.patrols.completed },
      model_provider: provider, model_name: model, generated_by: userId,
    }).select("id,kind,report_type,period_start,period_end,briefing_date,status,headline,body,metrics,model_provider,model_name,created_at").single();
    if (error) return json({ error: "Unable to save report" }, 500);
    return json({ briefing: row });
  }

  /* ---------- Trend / anomaly detection (statistical, explainable) ---------- */
  if (body.action === "anomalies") {
    let result: { anomalies: Anomaly[]; windowDays: number };
    try { result = await detectAnomalies(db); } catch { return json({ error: "Unable to collect operational data" }, 500); }
    const { data: run, error: runError } = await db.from("ai_analysis_runs").insert({
      tenant_id: profile.tenant_id, requested_by: userId, analysis_type: "anomaly", status: "completed", completed_at: new Date().toISOString(),
      model_provider: "vimba", model_name: "vimba-zscore-v1", input_scope: { windowDays: result.windowDays }, output_summary: { anomalies: result.anomalies.length },
    }).select("id").single();
    if (runError || !run) return json({ error: "Unable to record the analysis" }, 500);
    let stored: unknown[] = [];
    if (result.anomalies.length) {
      const { data: ins, error: insError } = await db.from("ai_insights").insert(result.anomalies.map((a) => ({
        tenant_id: profile.tenant_id, analysis_run_id: run.id, generated_by: userId, insight_type: a.direction === "up" ? "anomaly" : "trend",
        severity: a.severity, title: `${a.label}: ${a.direction === "up" ? "unusual increase" : "unusual decrease"}`, summary: a.summary,
        rationale: `Last 7 days compared with the preceding ${result.windowDays - 7} days; z-score ${a.zScore} (threshold 2).`, confidence: Math.min(0.99, Math.abs(a.zScore) / 6),
        evidence: [{ metric: "recent_mean", value: a.recent }, { metric: "baseline_mean", value: a.baselineMean }, { metric: "baseline_std", value: a.baselineStd }, { metric: "z_score", value: a.zScore }],
        recommended_actions: a.direction === "up" ? ["Review the underlying records for this period", "Check for a single site or shift driving the change", "Assign an owner to investigate"] : ["Confirm records are being captured correctly", "Check whether staffing or schedules changed"],
      }))).select("id,insight_type,severity,title,summary,rationale,confidence,evidence,recommended_actions,created_at");
      if (insError) return json({ error: "Unable to store results" }, 500);
      stored = ins ?? [];
    }
    return json({ runId: run.id, provider: "vimba", model: "vimba-zscore-v1", insights: stored, checked: 3 });
  }

  /* ---------- Copilot chat ---------- */
  if (body.action === "chat") {
    if (!client) return json({ error: "The AI provider is not configured for this workspace yet.", code: "provider_not_configured" }, 503);
    const input = parseChatInput(body);
    if ("error" in input) return json({ error: input.error }, 400);

    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await db.from("ai_copilot_messages").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("role", "user").gte("created_at", since);
    if ((count ?? 0) >= HOURLY_MESSAGE_LIMIT) return json({ error: "Hourly copilot limit reached. Please try again later." }, 429);

    const conversationId = input.conversationId ?? crypto.randomUUID();
    const { data: past } = await db.from("ai_copilot_messages").select("role,content").eq("conversation_id", conversationId).eq("user_id", userId).order("created_at", { ascending: false }).limit(20);
    // deno-lint-ignore no-explicit-any
    const messages: any[] = (past ?? []).reverse().map((m: { role: string; content: string }) => ({ role: m.role, content: m.content }));
    messages.push({ role: "user", content: input.message });

    let answer = ""; const used: string[] = [];
    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        // deno-lint-ignore no-explicit-any
        const res: any = await client.beta.messages.create({
          model: MODEL, max_tokens: 4000, betas: BETAS, fallbacks: "default",
          output_config: { effort: "low" }, system: COPILOT_SYSTEM_PROMPT, tools, messages,
        });
        if (res.stop_reason === "refusal") { answer = "I can't help with that request."; break; }
        if (res.stop_reason !== "tool_use") { answer = textOf(res.content) || "I couldn't produce an answer."; break; }
        messages.push({ role: "assistant", content: res.content });
        // deno-lint-ignore no-explicit-any
        const results = await Promise.all(res.content.filter((b: any) => b.type === "tool_use").map(async (b: any) => {
          used.push(b.name);
          try { return { type: "tool_result", tool_use_id: b.id, content: JSON.stringify(await runTool(db, b.name, b.input ?? {})).slice(0, 30000) }; }
          catch { return { type: "tool_result", tool_use_id: b.id, content: "Tool failed or you do not have access to this data.", is_error: true }; }
        }));
        messages.push({ role: "user", content: results });
        if (round === MAX_TOOL_ROUNDS - 1) answer = "I gathered data but ran out of steps. Please ask a narrower question.";
      }
    } catch (e) {
      console.error("copilot provider error", e instanceof Error ? e.message : e);
      return json({ error: "The AI provider is temporarily unavailable." }, 502);
    }
    await db.from("ai_copilot_messages").insert([
      { tenant_id: profile.tenant_id, user_id: userId, conversation_id: conversationId, role: "user", content: input.message },
      { tenant_id: profile.tenant_id, user_id: userId, conversation_id: conversationId, role: "assistant", content: answer, tool_calls: used },
    ]);
    return json({ conversationId, answer, toolsUsed: used });
  }

  return json({ error: "Unknown action" }, 400);
});
