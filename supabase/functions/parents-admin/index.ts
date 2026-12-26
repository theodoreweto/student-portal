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
  const origin = request.headers.get("Origin");
  const headers = responseHeaders(origin);
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405, headers);
  if (!supabaseUrl || !serviceRoleKey || !adminClient) return jsonResponse({ error: "Server configuration is incomplete." }, 500, headers);
  if (origin && !allowedOrigins.has(origin)) return jsonResponse({ error: "Origin not allowed." }, 403, headers);

  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) return jsonResponse({ error: "Missing authorization token." }, 401, headers);

  const { data: userData, error: userError } = await adminClient.auth.getUser(token);
  if (userError || !userData?.user) return jsonResponse({ error: "Not authenticated." }, 401, headers);
  const user = userData.user;

  const { data: parent, error: pErr } = await adminClient
    .from("parents")
    .select("user_id, full_name, email, phone, is_active")
    .eq("user_id", user.id)
    .maybeSingle();
  if (pErr || !parent || parent.is_active === false) return jsonResponse({ error: "Not authorized." }, 403, headers);

  let body: any = {};
  try { body = await request.json(); } catch (_e) { return jsonResponse({ error: "Invalid JSON body." }, 400, headers); }
  const action = String(body?.action || "");

  async function getLinks() {
    const { data, error } = await adminClient
      .from("parent_student_links")
      .select("id, student_user_id, relationship, is_active")
      .eq("parent_user_id", user.id)
      .eq("is_active", true);
    if (error) throw new Error(error.message);
    return data || [];
  }

  async function getLinkedStudents() {
    const links = await getLinks();
    const ids = links.map((l: any) => l.student_user_id).filter(Boolean);
    if (!ids.length) return { links, students: [] as any[] };
    const { data, error } = await adminClient
      .from("student_profiles")
      .select("user_id, full_name, student_id, form, programme, department, current_level, house, gender, avatar_url")
      .in("user_id", ids)
      .is("deleted_at", null)
      .order("full_name", { ascending: true });
    if (error) throw new Error(error.message);
    const relById: Record<string, string> = {};
    for (const l of links as any[]) relById[l.student_user_id] = l.relationship || "";
    const students = (data || []).map((s: any) => ({ ...s, relationship: relById[s.user_id] || "" }));
    return { links, students };
  }

  if (action === "dashboard") {
    try {
      const { students } = await getLinkedStudents();
      return jsonResponse({
        parent: { full_name: parent.full_name, email: parent.email, phone: parent.phone || "" },
        must_change_password: Boolean(user.user_metadata?.must_change_password),
        students,
      }, 200, headers);
    } catch (e) {
      console.error(e);
      return jsonResponse({ error: "Could not load dashboard." }, 500, headers);
    }
  }

  if (action === "get_student_results") {
    const studentUserId = String(body.student_user_id || "");
    if (!isUuid(studentUserId)) return jsonResponse({ error: "A valid student is required." }, 400, headers);
    try {
      const { students } = await getLinkedStudents();
      const student = students.find((s: any) => s.user_id === studentUserId);
      if (!student) return jsonResponse({ error: "You do not have access to this student." }, 403, headers);

      // PUBLISHED ONLY.
      let grades: any[] = [];
      let gErr: any = null;
      {
        const r = await adminClient
          .from("student_grades")
          .select("id, semester_id, subject, assessment_score, examination_score, score, grade_code, remark, examination_status, is_published, published_at, status")
          .eq("user_id", studentUserId)
          .eq("is_published", true)
          .order("subject", { ascending: true });
        grades = r.data || []; gErr = r.error;
        if (gErr && /remark|examination_status|column/i.test(String(gErr.message || ""))) {
          const r2 = await adminClient
            .from("student_grades")
            .select("id, semester_id, subject, assessment_score, examination_score, score, grade_code, is_published, published_at, status")
            .eq("user_id", studentUserId)
            .eq("is_published", true)
            .order("subject", { ascending: true });
          grades = r2.data || []; gErr = r2.error;
        }
      }
      if (gErr) { console.error(gErr.message); return jsonResponse({ error: "Could not load results." }, 500, headers); }

      const semesterIds = [...new Set((grades || []).map((g: any) => g.semester_id).filter(Boolean))];
      let semesters: any[] = [];
      if (semesterIds.length) {
        let tRes = await adminClient.from("academic_semesters").select("id, name, starts_on, ends_on").in("id", semesterIds);
        if (tRes.error && /starts_on|ends_on|column/i.test(String(tRes.error.message || ""))) {
          tRes = await adminClient.from("academic_semesters").select("id, name").in("id", semesterIds);
        }
        semesters = tRes.data || [];
      }
      const semesterById: Record<string, any> = {};
      for (const t of semesters) semesterById[t.id] = t;
      const rows = (grades || []).map((g: any) => {
        const examStatus = String(g.examination_status || "Present");
        const present = examStatus === "Present";
        return {
          ...g,
          examination_status: examStatus,
          assessment_score: g.assessment_score ?? null,
          examination_score: present ? (g.examination_score ?? null) : null,
          score: present ? (g.score ?? null) : null,
          grade_code: present ? (g.grade_code ?? null) : null,
          remark: g.remark ?? null,
          semester_name: semesterById[g.semester_id]?.name || "Semester",
          semester_starts_on: semesterById[g.semester_id]?.starts_on || null,
          semester_ends_on: semesterById[g.semester_id]?.ends_on || null,
        };
      });

      // Group by semester
      const bySemester: Record<string, any> = {};
      for (const r of rows) {
        const key = r.semester_id || r.semester_name;
        if (!bySemester[key]) bySemester[key] = { semester_id: r.semester_id, semester_name: r.semester_name, semester_starts_on: r.semester_starts_on, semester_ends_on: r.semester_ends_on, rows: [] };
        bySemester[key].rows.push(r);
      }
      const semestersOut = Object.values(bySemester).sort((a: any, b: any) => String(b.semester_starts_on || b.semester_name || '').localeCompare(String(a.semester_starts_on || a.semester_name || '')) || String(a.semester_name).localeCompare(String(b.semester_name)));

      return jsonResponse({ student, semesters: semestersOut }, 200, headers);
    } catch (e) {
      console.error(e);
      return jsonResponse({ error: "Could not load results." }, 500, headers);
    }
  }

  if (action === "change_password") {
    const newPassword = typeof body.new_password === "string" ? body.new_password : "";
    if (newPassword.length < 8) return jsonResponse({ error: "New password must be at least 8 characters." }, 400, headers);
    const { error: upErr } = await adminClient.auth.admin.updateUserById(user.id, {
      password: newPassword,
      user_metadata: { ...(user.user_metadata || {}), must_change_password: false },
    });
    if (upErr) { console.error("change_password", upErr.message); return jsonResponse({ error: "Could not update password." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }

  return jsonResponse({ error: "Unknown action." }, 400, headers);
});
