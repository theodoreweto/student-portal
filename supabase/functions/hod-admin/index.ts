import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const allowedOrigins = new Set([
  "http://127.0.0.1:8000",
  "http://localhost:8000",
  "https://theodoreweto.github.io",
]);

const adminClient = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
  : null;

function responseHeaders(origin: string | null) {
  const headers = new Headers({
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  });
  if (origin && allowedOrigins.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}
function jsonResponse(body: unknown, status: number, headers: Headers) {
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify(body), { status, headers });
}
function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  const headers = responseHeaders(origin);
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (origin && !allowedOrigins.has(origin)) return jsonResponse({ error: "Origin is not allowed." }, 403, headers);
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405, headers);
  if (!adminClient) return jsonResponse({ error: "Service is not configured." }, 503, headers);

  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) return jsonResponse({ error: "Authentication required." }, 401, headers);
  const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
  if (userErr || !userData?.user) return jsonResponse({ error: "Invalid session." }, 401, headers);
  const user = userData.user;

  const { data: hod, error: hErr } = await adminClient
    .from("hods").select("user_id, full_name, email, department, is_active").eq("user_id", user.id).maybeSingle();
  if (hErr) { console.error(hErr.message); return jsonResponse({ error: "Could not verify HOD account." }, 500, headers); }
  if (!hod || !hod.is_active) return jsonResponse({ error: "This account is not an active HOD account." }, 403, headers);

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return jsonResponse({ error: "Invalid JSON body." }, 400, headers);
    body = parsed as Record<string, unknown>;
  } catch { return jsonResponse({ error: "Invalid JSON." }, 400, headers); }

  const action = String(body.action || "");

  if (action === "me") {
    return jsonResponse({ hod: { ...hod, email: hod.email || user.email || "" } }, 200, headers);
  }

  if (action === "dashboard") {
    const { data: assigns, error: aErr } = await adminClient
      .from("teacher_class_assignments").select("id, teacher_user_id, class_name, subject, term_name").order("class_name", { ascending: true });
    if (aErr) { console.error(aErr.message); return jsonResponse({ error: "Could not load assignments." }, 500, headers); }
    const assignments = assigns || [];

    const teacherIds = [...new Set(assignments.map((a: any) => a.teacher_user_id).filter(Boolean))];
    let teacherMap: Record<string, any> = {};
    if (teacherIds.length) {
      const { data: tRows, error: tErr } = await adminClient.from("teachers").select("user_id, full_name, email").in("user_id", teacherIds);
      if (tErr) { console.error(tErr.message); return jsonResponse({ error: "Could not load teachers." }, 500, headers); }
      for (const t of (tRows || [])) teacherMap[t.user_id] = t;
    }

    const teachers = assignments.map((a: any) => {
      const t = teacherMap[a.teacher_user_id] || {};
      return { teacher_user_id: a.teacher_user_id, full_name: t.full_name || "Unknown teacher", email: t.email || "", class_name: a.class_name, subject: a.subject, term_name: a.term_name || "" };
    });

    const { data: profs, error: pErr } = await adminClient
      .from("student_profiles").select("user_id, full_name, student_id, form, programme, house").is("deleted_at", null).order("full_name", { ascending: true });
    if (pErr) { console.error(pErr.message); return jsonResponse({ error: "Could not load students." }, 500, headers); }
    const students = (profs || []).map((p: any) => ({ ...p, class_name: p.form }));

    const { count: unpublishedCount, error: uErr } = await adminClient
      .from("student_grades").select("id", { count: "exact", head: true }).eq("is_published", false);
    if (uErr) { console.error(uErr.message); /* non-fatal */ }

    const classes = assignments.map((a: any) => ({ class_name: a.class_name, subject: a.subject, term_name: a.term_name || "" }));

    return jsonResponse({
      hod: { ...hod, email: hod.email || user.email || "" },
      teachers_count: teacherIds.length,
      assignments_count: assignments.length,
      students_count: students.length,
      unpublished_count: unpublishedCount || 0,
      teachers,
      students,
      classes,
    }, 200, headers);
  }

  if (action === "list_results") {
    const className = String(body.class_name || "").trim();
    const subject = String(body.subject || "").trim();
    const termName = String(body.term_name || "").trim();
    if (!className || !subject || !termName) return jsonResponse({ error: "class_name, subject and term_name are required." }, 400, headers);

    const { data: profs, error: pErr } = await adminClient
      .from("student_profiles").select("user_id, full_name, student_id").eq("form", className).is("deleted_at", null).order("full_name", { ascending: true });
    if (pErr) { console.error(pErr.message); return jsonResponse({ error: "Could not load students." }, 500, headers); }
    const students = profs || [];
    const userIds = students.map((s: any) => s.user_id);

    let terms: any[] = [];
    if (userIds.length) {
      const { data: tRows, error: termErr } = await adminClient.from("academic_terms").select("id, user_id, name").in("user_id", userIds).eq("name", termName);
      if (termErr) { console.error(termErr.message); return jsonResponse({ error: "Could not load terms." }, 500, headers); }
      terms = tRows || [];
    }
    const termByUser: Record<string, string> = {};
    for (const t of terms) termByUser[t.user_id] = t.id;
    const termIds = terms.map((t: any) => t.id);

    let grades: any[] = [];
    if (termIds.length) {
      const { data: gRows, error: gErr } = await adminClient
        .from("student_grades").select("id, user_id, term_id, subject, assessment_score, examination_score, score, is_published")
        .in("term_id", termIds).eq("subject", subject);
      if (gErr) { console.error(gErr.message); return jsonResponse({ error: "Could not load grades." }, 500, headers); }
      grades = gRows || [];
    }
    const gradeByUser: Record<string, any> = {};
    for (const g of grades) gradeByUser[g.user_id] = g;

    const rows = students.map((s: any) => {
      const g = gradeByUser[s.user_id] || {};
      return {
        user_id: s.user_id, full_name: s.full_name, student_id: s.student_id,
        term_id: termByUser[s.user_id] || null, grade_id: g.id || null,
        assessment_score: g.assessment_score ?? null, examination_score: g.examination_score ?? null,
        score: g.score ?? null, is_published: !!g.is_published,
      };
    });
    return jsonResponse({ rows }, 200, headers);
  }

  if (action === "publish_results") {
    const className = String(body.class_name || "").trim();
    const subject = String(body.subject || "").trim();
    const termName = String(body.term_name || "").trim();
    if (!className || !subject || !termName) return jsonResponse({ error: "class_name, subject and term_name are required." }, 400, headers);

    const { data: profs, error: pErr } = await adminClient.from("student_profiles").select("user_id").eq("form", className).is("deleted_at", null);
    if (pErr) { console.error(pErr.message); return jsonResponse({ error: "Could not load students." }, 500, headers); }
    const userIds = (profs || []).map((p: any) => p.user_id);
    if (!userIds.length) return jsonResponse({ published: 0 }, 200, headers);

    const { data: tRows, error: termErr } = await adminClient.from("academic_terms").select("id").in("user_id", userIds).eq("name", termName);
    if (termErr) { console.error(termErr.message); return jsonResponse({ error: "Could not load terms." }, 500, headers); }
    const termIds = (tRows || []).map((t: any) => t.id);
    if (!termIds.length) return jsonResponse({ published: 0 }, 200, headers);

    const { data: updated, error: upErr } = await adminClient
      .from("student_grades").update({ is_published: true, updated_at: new Date().toISOString() })
      .in("term_id", termIds).eq("subject", subject).eq("is_published", false).select("id");
    if (upErr) { console.error(upErr.message); return jsonResponse({ error: "Could not publish results." }, 500, headers); }
    return jsonResponse({ published: (updated || []).length }, 200, headers);
  }

  return jsonResponse({ error: "Unknown action." }, 400, headers);
});
