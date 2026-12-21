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

  const { data: teacher, error: tErr } = await adminClient
    .from("teachers").select("user_id, full_name, email, phone, is_active").eq("user_id", user.id).maybeSingle();
  if (tErr) { console.error(tErr.message); return jsonResponse({ error: "Could not verify teacher account." }, 500, headers); }
  if (!teacher || !teacher.is_active) return jsonResponse({ error: "This account is not an active teacher account." }, 403, headers);

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return jsonResponse({ error: "Invalid JSON body." }, 400, headers);
    body = parsed as Record<string, unknown>;
  } catch { return jsonResponse({ error: "Invalid JSON." }, 400, headers); }

  const action = String(body.action || "");

  if (action === "me") {
    return jsonResponse({ teacher: { ...teacher, email: teacher.email || user.email || "" } }, 200, headers);
  }

  if (action === "dashboard") {
    const { data: assigns, error: aErr } = await adminClient
      .from("teacher_class_assignments").select("id, class_name, subject, term_name")
      .eq("teacher_user_id", user.id).order("class_name", { ascending: true });
    if (aErr) { console.error(aErr.message); return jsonResponse({ error: "Could not load assignments." }, 500, headers); }
    const assignments = assigns || [];
    const classNames = [...new Set(assignments.map((a: any) => a.class_name).filter(Boolean))];

    let students: any[] = [];
    if (classNames.length) {
      const { data: profs, error: pErr } = await adminClient
        .from("student_profiles").select("user_id, full_name, student_id, form, programme, current_level, house")
        .in("form", classNames).is("deleted_at", null).order("full_name", { ascending: true });
      if (pErr) { console.error(pErr.message); return jsonResponse({ error: "Could not load students." }, 500, headers); }
      students = (profs || []).map((p: any) => ({ ...p, class_name: p.form }));
    }

    const countByClass: Record<string, number> = {};
    for (const s of students) countByClass[s.class_name] = (countByClass[s.class_name] || 0) + 1;
    const classes = assignments.map((a: any) => ({
      class_name: a.class_name, subject: a.subject, term: a.term_name || "",
      student_count: countByClass[a.class_name] || 0,
    }));
    const currentTerm = assignments.find((a: any) => a.term_name)?.term_name || null;

    return jsonResponse({
      teacher: { ...teacher, email: teacher.email || user.email || "" },
      classes_count: classNames.length, students_count: students.length, pending_scores: 0,
      current_term: currentTerm, classes, students,
    }, 200, headers);
  }

  if (action === "list_scores") {
    const className = String(body.class_name || "").trim();
    const subject = String(body.subject || "").trim();
    const termName = String(body.term_name || "").trim();
    if (!className || !subject || !termName) return jsonResponse({ error: "class_name, subject and term_name are required." }, 400, headers);

    const { data: assign } = await adminClient.from("teacher_class_assignments").select("id")
      .eq("teacher_user_id", user.id).eq("class_name", className).eq("subject", subject).eq("term_name", termName).maybeSingle();
    if (!assign) return jsonResponse({ error: "You are not assigned to this class/subject/term." }, 403, headers);

    const { data: profs } = await adminClient.from("student_profiles").select("user_id").eq("form", className).is("deleted_at", null);
    const allowed = new Set((profs || []).map((p: any) => p.user_id));

    let saved = 0;
    for (const r of rows as any[]) {
      const uid = String(r.user_id || "");
      if (!isUuid(uid) || !allowed.has(uid)) continue;
      let termId = String(r.term_id || "");
      // Auto-create the term record for this student if missing (terms are per-student in this schema)
      if (!isUuid(termId)) {
        const { data: existingTerm } = await adminClient.from("academic_terms").select("id").eq("user_id", uid).eq("name", termName).maybeSingle();
        if (existingTerm?.id) {
          termId = existingTerm.id;
        } else {
          const { data: createdTerm, error: ctErr } = await adminClient.from("academic_terms").insert({ user_id: uid, name: termName }).select("id").single();
          if (ctErr || !createdTerm) { console.error(ctErr?.message); return jsonResponse({ error: "Could not create term for a student." }, 500, headers); }
          termId = createdTerm.id;
        }
      }
      const ca = r.assessment_score === null || r.assessment_score === "" || r.assessment_score === undefined ? null : Number(r.assessment_score);
      const ex = r.examination_score === null || r.examination_score === "" || r.examination_score === undefined ? null : Number(r.examination_score);
      if (ca !== null && (isNaN(ca) || ca < 0 || ca > 30)) return jsonResponse({ error: "Class score must be between 0 and 30." }, 400, headers);
      if (ex !== null && (isNaN(ex) || ex < 0 || ex > 70)) return jsonResponse({ error: "Exam score must be between 0 and 70." }, 400, headers);

      const { data: existing } = await adminClient.from("student_grades").select("id").eq("user_id", uid).eq("term_id", termId).eq("subject", subject).maybeSingle();
      if (existing) {
        const { error: uErr } = await adminClient.from("student_grades").update({ assessment_score: ca, examination_score: ex, updated_at: new Date().toISOString() }).eq("id", existing.id);
        if (uErr) return jsonResponse({ error: "Could not save a score row." }, 500, headers);
      } else {
        const { error: iErr } = await adminClient.from("student_grades").insert({ user_id: uid, term_id: termId, subject, assessment_score: ca, examination_score: ex, is_published: false });
        if (iErr) { console.error(iErr.message); return jsonResponse({ error: "Could not save a score row." }, 500, headers); }
      }
      saved++;
    }
    return jsonResponse({ saved }, 200, headers);
  }

  return jsonResponse({ error: "Unknown action." }, 400, headers);
});
