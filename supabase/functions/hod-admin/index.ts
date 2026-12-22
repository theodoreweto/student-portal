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
    .from("hods").select("user_id, full_name, email, department, is_active, staff_id").eq("user_id", user.id).maybeSingle();
  if (hErr) { console.error(hErr.message); return jsonResponse({ error: "Could not verify HOD account." }, 500, headers); }
  if (!hod || !hod.is_active) return jsonResponse({ error: "This account is not an active HOD account." }, 403, headers);

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return jsonResponse({ error: "Invalid JSON body." }, 400, headers);
    body = parsed as Record<string, unknown>;
  } catch { return jsonResponse({ error: "Invalid JSON." }, 400, headers); }

  const action = String(body.action || "");
  const dept = String(hod.department || "").trim();

  async function getDeptAssignments() {
    let q = adminClient.from("teacher_class_assignments").select("id, teacher_user_id, class_name, subject, term_name, department, academic_year, is_active");
    if (dept) q = q.eq("department", dept);
    let { data, error } = await q.order("class_name", { ascending: true });
    if (error) {
      // backward compatibility before hardening migration
      let q2 = adminClient.from("teacher_class_assignments").select("id, teacher_user_id, class_name, subject, term_name, department");
      if (dept) q2 = q2.eq("department", dept);
      const fb = await q2.order("class_name", { ascending: true });
      data = fb.data as any; error = fb.error as any;
    }
    if (error) throw new Error(error.message);
    let rows = (data || []).filter((a: any) => a.is_active !== false);
    if (!rows.length && dept) {
      const { data: tRows } = await adminClient.from("teachers").select("user_id").eq("department", dept);
      const ids = (tRows || []).map((t: any) => t.user_id);
      if (ids.length) {
        let { data: a2, error: a2Err } = await adminClient.from("teacher_class_assignments").select("id, teacher_user_id, class_name, subject, term_name, department, academic_year, is_active").in("teacher_user_id", ids);
        if (a2Err) {
          const fb2 = await adminClient.from("teacher_class_assignments").select("id, teacher_user_id, class_name, subject, term_name, department").in("teacher_user_id", ids);
          a2 = fb2.data as any;
        }
        rows = (a2 || []).filter((a: any) => a.is_active !== false);
      }
    }
    return rows;
  }

  async function getDeptTeacherIds(assignments: any[]) {
    const ids = new Set<string>();
    for (const a of assignments) if (a.teacher_user_id) ids.add(a.teacher_user_id);
    if (dept) {
      const { data: tRows } = await adminClient.from("teachers").select("user_id").eq("department", dept);
      for (const t of (tRows || [])) ids.add(t.user_id);
    }
    return [...ids];
  }

  async function getDeptStudents(assignments: any[]) {
    const classNames = [...new Set(assignments.map((a: any) => a.class_name).filter(Boolean))];
    let students: any[] = [];
    if (dept) {
      const { data } = await adminClient.from("student_profiles")
        .select("user_id, full_name, student_id, form, programme, house, gender, department, avatar_url, admission_date, year_of_completion, current_level")
        .eq("department", dept).is("deleted_at", null).order("full_name", { ascending: true });
      students = data || [];
    }
    if (!students.length && classNames.length) {
      const { data } = await adminClient.from("student_profiles")
        .select("user_id, full_name, student_id, form, programme, house, gender, department, avatar_url, admission_date, year_of_completion, current_level")
        .in("form", classNames).is("deleted_at", null).order("full_name", { ascending: true });
      students = data || [];
    }
    if (!dept && !classNames.length) return [];
    return students.map((p: any) => ({ ...p, class_name: p.form }));
  }

  function inDeptClass(className: string, assignments: any[]) {
    return assignments.some((a: any) => a.class_name === className);
  }

  if (action === "me") {
    return jsonResponse({ hod: { ...hod, email: hod.email || user.email || "" } }, 200, headers);
  }

  if (action === "dashboard") {
    try {
      const assignments = await getDeptAssignments();
      const teacherIds = await getDeptTeacherIds(assignments);
      let teacherMap: Record<string, any> = {};
      if (teacherIds.length) {
        const { data: tRows } = await adminClient.from("teachers").select("user_id, full_name, email, department, is_active, staff_id").in("user_id", teacherIds);
        for (const t of (tRows || [])) teacherMap[t.user_id] = t;
      }
      const teachers = assignments.map((a: any) => {
        const t = teacherMap[a.teacher_user_id] || {};
        return { teacher_user_id: a.teacher_user_id, full_name: t.full_name || "Unknown teacher", email: t.email || "", class_name: a.class_name, subject: a.subject, term_name: a.term_name || "" };
      });
      const students = await getDeptStudents(assignments);
      const classNames = [...new Set(assignments.map((a: any) => a.class_name).filter(Boolean))];
      const counts: any = { submitted: 0, under_review: 0, rejected: 0, approved: 0, published: 0, draft: 0 };
      if (classNames.length) {
        const { data: profs } = await adminClient.from("student_profiles").select("user_id, form").in("form", classNames).is("deleted_at", null);
        const userIds = (profs || []).map((p: any) => p.user_id);
        if (userIds.length) {
          const { data: grades } = await adminClient.from("student_grades").select("status,is_published").in("user_id", userIds);
          for (const g of (grades || [])) {
            const st = g.status || (g.is_published ? "published" : "draft");
            if (counts[st] !== undefined) counts[st] += 1;
          }
        }
      }
      return jsonResponse({
        hod: { ...hod, email: hod.email || user.email || "" },
        department: dept || null,
        teachers_count: teacherIds.length,
        assignments_count: assignments.length,
        students_count: students.length,
        counts,
        teachers, students,
        classes: assignments.map((a: any) => ({ class_name: a.class_name, subject: a.subject, term_name: a.term_name || "" })),
        warning: !dept ? "Your HOD account has no department assigned. Ask an administrator to assign your department." : null,
      }, 200, headers);
    } catch (e) {
      console.error((e as Error).message);
      return jsonResponse({ error: "Could not load dashboard." }, 500, headers);
    }
  }

  async function listRows(className: string, subject: string, termName: string) {
    const 
 assignments = await getDeptAssignments();
    if (!dept) return { error: "Your HOD account has no department assigned.", status: 403, rows: [] as any[] };
    if (!inDeptClass(className, assignments)) return { error: "You are not allowed to access this class/department.", status: 403, rows: [] as any[] };
    const { data: profs, error: pErr } = await adminClient
      .from("student_profiles").select("user_id, full_name, student_id, form, department")
      .eq("form", className).is("deleted_at", null).order("full_name", { ascending: true });
    if (pErr) return { error: "Could not load students.", status: 500, rows: [] as any[] };
    const students = (profs || []).filter((p: any) => !p.department || p.department === dept || inDeptClass(className, assignments));
    const userIds = students.map((s: any) => s.user_id);
    let terms: any[] = [];
    if (userIds.length) {
      const { data: tRows } = await adminClient.from("academic_terms").select("id, user_id, name").in("user_id", userIds).eq("name", termName);
      terms = tRows || [];
    }
    const termByUser: Record<string, string> = {};
    for (const t of terms) termByUser[t.user_id] = t.id;
    const termIds = terms.map((t: any) => t.id);
    let grades: any[] = [];
    if (termIds.length) {
      const { data: gRows } = await adminClient.from("student_grades")
        .select("id, user_id, term_id, subject, assessment_score, examination_score, score, is_published, status, review_comment")
        .in("term_id", termIds).eq("subject", subject);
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
        status: g.status || (g.is_published ? "published" : "draft"),
        review_comment: g.review_comment || null,
      };
    });
    return { rows, error: null, status: 200 };
  }

  if (action === "list_results") {
    const className = String(body.class_name || "").trim();
    const subject = String(body.subject || "").trim();
    const termName = String(body.term_name || "").trim();
    if (!className || !subject || !termName) return jsonResponse({ error: "class_name, subject and term_name are required." }, 400, headers);
    const out = await listRows(className, subject, termName);
    if (out.error) return jsonResponse({ error: out.error }, out.status, headers);
    return jsonResponse({ rows: out.rows }, 200, headers);
  }

  async function transitionResults(opts: { className: string; subject: string; termName: string; from: string[]; to: string; requireComment?: boolean; comment?: string }) {
    const { className, subject, termName, from, to, requireComment, comment } = opts;
    const assignments = await getDeptAssignments();
    if (!dept) return { error: "Your HOD account has no department assigned.", status: 403 };
    if (!inDeptClass(className, assignments)) return { error: "You are not allowed to access this class/department.", status: 403 };
    if (requireComment && !comment) return { error: "A reason/comment is required when rejecting results.", status: 400 };
    const { data: profs } = await adminClient.from("student_profiles").select("user_id, department").eq("form", className).is("deleted_at", null);
    const students = (profs || []).filter((p: any) => !p.department || p.department === dept);
    const userIds = students.map((p: any) => p.user_id);
    if (!userIds.length) return { updated: 0 };
    const { data: tRows } = await adminClient.from("academic_terms").select("id,user_id").in("user_id", userIds).eq("name", termName);
    const termIds = (tRows || []).map((t: any) => t.id);
    if (!termIds.length) return { updated: 0 };
    const now = new Date().toISOString();
    const patch: any = { status: to, reviewed_by: user.id, reviewed_at: now, updated_at: now };
    if (to === "rejected") { patch.review_comment = comment; }
    if (to === "approved") { patch.approved_by = user.id; patch.approved_at = now; patch.review_comment = comment || null; }
    if (to === "published") { patch.published_by = user.id; patch.published_at = now; patch.is_published = true; }
    if (to === "under_review") { patch.review_comment = null; }
    const { data: updated, error } = await adminClient.from("student_grades").update(patch).in("term_id", termIds).eq("subject", subject).in("status", from).select("id, user_id, term_id");
    if (error) { console.error(error.message); return { error: "Could not update results.", status: 500 }; }
    for (const row of (updated || [])) {
      try { await adminClient.from("result_workflow_audit").insert({ grade_id: row.id, user_id: row.user_id, term_id: row.term_id, subject, action: to, actor_user_id: user.id, actor_role: "hod", comment: comment || null }); } catch (_e) {}
    }
    return { updated: (updated || []).length };
  }

  if (["set_under_review","approve_results","reject_results","publish_results"].includes(action)) {
    const className = String(body.class_name || "").trim();
    const subject = String(body.subject || "").trim();
    const termName = String(body.term_name || "").trim();
    const comment = String(body.comment || "").trim() || undefined;
    if (!className || !subject || !termName) return jsonResponse({ error: "class_name, subject and term_name are required." }, 400, headers);
    let out: any;
    if (action === "publish_results") out = await transitionResults({ className, subject, termName, from: ["approved"], to: "published", comment });
    else if (action === "approve_results") out = await transitionResults({ className, subject, termName, from: ["submitted","under_review"], to: "approved", comment });
    else if (action === "reject_results") out = await transitionResults({ className, subject, termName, from: ["submitted","under_review","approved"], to: "rejected", requireComment: true, comment });
    else out = await transitionResults({ className, subject, termName, from: ["submitted"], to: "under_review", comment });
    if (out?.error) return jsonResponse({ error: out.error }, out.status || 400, headers);
    return jsonResponse({ ok: true, ...out }, 200, headers);
  }

  if (action === "get_student_profile") {
    if (!dept) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const studentUserId = String(body.user_id || "").trim();
    if (!isUuid(studentUserId)) return jsonResponse({ error: "A valid student ID is required." }, 400, headers);
    const assignments = await getDeptAssignments();
    const classNames = new Set(assignments.map((a: any) => a.class_name));
    const { data: profile } = await adminClient.from("student_profiles").select("*").eq("user_id", studentUserId).is("deleted_at", null).maybeSingle();
    if (!profile) return jsonResponse({ error: "Student not found." }, 404, headers);
    const allowed = (profile.department && profile.department === dept) || (profile.form && classNames.has(profile.form));
    if (!allowed) return jsonResponse({ error: "You are not allowed to view this student profile." }, 403, headers);
    return jsonResponse({ profile }, 200, headers);
  }

  return jsonResponse({ error: "Unknown action." }, 400, headers);
});
