import { createClient } from "npm:@supabase/supabase-js@2";
import { buildXlsxTemplate, parseXlsx } from "./xlsx.ts";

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

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return jsonResponse({ error: "Invalid JSON body." }, 400, headers);
    body = parsed as Record<string, unknown>;
  } catch { return jsonResponse({ error: "Invalid JSON." }, 400, headers); }

  const action = String(body.action || "");

  // Public self-registration (no teacher session required).
  if (action === "register_teacher") {
    const fullName = String(body.full_name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const phone = String(body.phone || "").trim() || null;
    const staffId = String(body.staff_id || "").trim() || null;
    const password = String(body.password || "");
    if (!fullName) return jsonResponse({ error: "Full name is required." }, 400, headers);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ error: "A valid email address is required." }, 400, headers);
    if (password.length < 8) return jsonResponse({ error: "Password must be at least 8 characters." }, 400, headers);

    const { data: existingTeacher } = await adminClient.from("teachers").select("user_id, approval_status, status, is_active").ilike("email", email).maybeSingle();
    if (existingTeacher) {
      const st = String((existingTeacher as any).approval_status || existingTeacher.status || "").toLowerCase();
      if (st === "pending") return jsonResponse({ error: "An account with this email is already registered and awaiting administrator approval." }, 409, headers);
      if (st === "rejected") return jsonResponse({ error: "This email was previously reviewed. Contact the administrator for assistance." }, 409, headers);
      return jsonResponse({ error: "An account with this email already exists. Please sign in." }, 409, headers);
    }
    const { data: existingReg } = await adminClient.from("teacher_self_registrations").select("id,status").ilike("email", email).maybeSingle();
    if (existingReg && String((existingReg as any).status || "pending") === "pending") {
      return jsonResponse({ error: "A registration for this email is already pending administrator approval." }, 409, headers);
    }

    const { data: created, error: cErr } = await adminClient.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { full_name: fullName, role: "teacher", phone: phone || "" },
    });
    if (cErr || !created?.user) {
      const msg = String(cErr?.message || "").toLowerCase();
      if (msg.includes("already") || msg.includes("exists") || msg.includes("registered")) {
        return jsonResponse({ error: "An account with this email already exists." }, 409, headers);
      }
      console.error("register_teacher auth", cErr?.message);
      return jsonResponse({ error: "Could not create account. Please try again." }, 400, headers);
    }

    let insErr: any = null;
    ({ error: insErr } = await adminClient.from("teachers").upsert({
      user_id: created.user.id, full_name: fullName, email, phone, staff_id: staffId,
      department: null, department_id: null, is_active: false, status: "pending",
      approval_status: "pending", registration_source: "self", updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" }));
    if (insErr) {
      ({ error: insErr } = await adminClient.from("teachers").upsert({
        user_id: created.user.id, full_name: fullName, email, phone, staff_id: staffId,
        department: null, is_active: false, status: "inactive", updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" }));
    }
    if (insErr) {
      console.error("register_teacher profile", insErr.message);
      await adminClient.auth.admin.deleteUser(created.user.id);
      return jsonResponse({ error: "Could not save teacher registration. Please try again." }, 500, headers);
    }

    await adminClient.from("teacher_self_registrations").upsert({
      user_id: created.user.id, full_name: fullName, staff_id: staffId, email, phone,
      status: "pending", updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });

    const { data: admins } = await adminClient.from("admissions_staff").select("user_id").eq("is_active", true);
    const adminIds = (admins || []).map((a: any) => a.user_id).filter(Boolean);
    if (adminIds.length) {
      await adminClient.from("notifications").insert(adminIds.map((aid: string) => ({
        recipient_role: "admin", recipient_user_id: aid, event_type: "teacher_self_registration",
        title: "New teacher registration pending approval",
        body: `${fullName} (${email}) registered as a teacher and is awaiting administrator approval.`,
        link_view: "teacher-approvals", related_entity_type: "teachers", related_entity_id: created.user.id,
      })));
    }
    return jsonResponse({ ok: true, pending: true, message: "Your account has been created successfully and is awaiting administrator approval." }, 200, headers);
  }

  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) return jsonResponse({ error: "Authentication required." }, 401, headers);
  const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
  if (userErr || !userData?.user) return jsonResponse({ error: "Invalid session." }, 401, headers);
  const user = userData.user;

  const { data: teacher, error: tErr } = await adminClient
    .from("teachers").select("user_id, full_name, email, phone, staff_id, is_active, status, department, department_id, approval_status, rejected_reason, avatar_url, registration_source, approved_at, created_at, updated_at").eq("user_id", user.id).maybeSingle();
  if (tErr) { console.error(tErr.message); return jsonResponse({ error: "Could not verify teacher account." }, 500, headers); }
  const approval = String((teacher as any)?.approval_status || "").toLowerCase();
  if (!teacher) return jsonResponse({ error: "This account is not a teacher account." }, 403, headers);
  if (approval === "pending" || teacher.status === "pending") return jsonResponse({ error: "Your account is pending administrator approval.", pending: true }, 403, headers);
  if (approval === "rejected" || teacher.status === "rejected") return jsonResponse({ error: "Your registration was not approved." + ((teacher as any).rejected_reason ? " Reason: " + (teacher as any).rejected_reason : ""), rejected: true }, 403, headers);
  if (approval === "suspended" || teacher.status === "suspended" || teacher.status === "inactive" || !teacher.is_active) return jsonResponse({ error: "This teacher account is not active. Contact the administrator." }, 403, headers);

  if (action === "me") {
    return jsonResponse({ teacher: { ...teacher, email: teacher.email || user.email || "" } }, 200, headers);
  }

  async function getAssignments() {
    let { data, error } = await adminClient
      .from("teacher_class_assignments").select("id, class_name, subject, semester_name, department, academic_year, is_active")
      .eq("teacher_user_id", user.id).order("class_name", { ascending: true });
    if (error) {
      const fb = await adminClient
        .from("teacher_class_assignments").select("id, class_name, subject, semester_name, department")
        .eq("teacher_user_id", user.id).order("class_name", { ascending: true });
      data = fb.data as any; error = fb.error as any;
    }
    if (error) { console.error(error.message); return []; }
    return (data || []).filter((a: any) => a.is_active !== false);
  }

  async function ensureSemestersForStudents(semesterName: string, userIds: string[]) {
    const map: Record<string, string> = {};
    const ids = [...new Set(userIds.filter(Boolean))];
    if (!semesterName || !ids.length) return map;
    const { data: existing } = await adminClient.from("academic_semesters")
      .select("id, user_id").in("user_id", ids).eq("name", semesterName);
    for (const row of (existing || []) as any[]) map[row.user_id] = row.id;
    const missing = ids.filter((id) => !map[id]);
    if (missing.length) {
      const { data: currentRows } = await adminClient.from("academic_semesters")
        .select("user_id").in("user_id", missing).eq("is_current", true);
      const hasCurrent = new Set((currentRows || []).map((r: any) => r.user_id));
      const { error } = await adminClient.from("academic_semesters")
        .upsert(missing.map((uid) => ({ user_id: uid, name: semesterName, week: 1, total_weeks: 1, is_current: !hasCurrent.has(uid) })),
          { onConflict: "user_id,name", ignoreDuplicates: true });
      if (error) console.error("ensureSemestersForStudents", error.message);
      const { data: refetched } = await adminClient.from("academic_semesters")
        .select("id, user_id").in("user_id", ids).eq("name", semesterName);
      for (const row of (refetched || []) as any[]) map[row.user_id] = row.id;
    }
    return map;
  }

  async function getAcademicOptions(assignments: any[]) {
    const classNames = [...new Set(assignments.map((a: any) => a.class_name).filter(Boolean))];
    const deptNames = [...new Set(assignments.map((a: any) => a.department).filter(Boolean))];
    const { data: deptRows } = await adminClient.from("departments").select("id,name,code,is_active").eq("is_active", true).order("name");
    const { data: subjectRows } = await adminClient.from("department_subjects").select("department_id,subject_name,subject_code,subject_type,is_active").eq("is_active", true).order("subject_name");
    const { data: deptClassRows } = deptNames.length
      ? await adminClient.from("department_classes").select("name,department_id,academic_year,level,status").in("name", classNames)
      : { data: [] };
    const { data: semesterRows } = await adminClient.from("academic_semesters").select("name").limit(500);
    const departments = (deptRows || []).map((d: any) => ({
      id: d.id, name: d.name, code: d.code || "",
      subjects: (subjectRows || []).filter((s: any) => s.department_id === d.id)
        .map((s: any) => ({ name: s.subject_name, code: s.subject_code || "", type: s.subject_type || "core" })),
    }));
    const collect = (...values: any[]) => [...new Set(values.map((v) => String(v || "").trim()).filter(Boolean))].sort();
    const currentYear = new Date().getFullYear();
    return {
      departments,
      classes: collect(...classNames, ...(deptClassRows || []).map((c: any) => c.name)),
      semesters: collect(...assignments.map((a: any) => a.semester_name), ...(semesterRows || []).map((t: any) => t.name), "Semester 1", "Semester 2"),
      academic_years: collect(...assignments.map((a: any) => a.academic_year), ...(deptClassRows || []).map((c: any) => c.academic_year), `${currentYear}/${currentYear + 1}`),
      assignments: assignments.map((a: any) => ({ class_name: a.class_name, subject: a.subject, semester_name: a.semester_name || "", academic_year: a.academic_year || "", department: a.department || "" })),
    };
  }

  if (action === "get_academic_options") {
    const assignments = await getAssignments();
    return jsonResponse(await getAcademicOptions(assignments), 200, headers);
  }

  if (action === "dashboard") {
    const assignments = await getAssignments();
    const academic = await getAcademicOptions(assignments);
    const classNames = [...new Set(assignments.map((a: any) => a.class_name).filter(Boolean))];

    let students: any[] = [];
    if (classNames.length) {
      const { data: profs, error: pErr } = await adminClient
        .from("student_profiles").select("user_id, full_name, student_id, form, programme, current_level, house, gender, department, avatar_url")
        .in("form", classNames).is("deleted_at", null).order("full_name", { ascending: true });
      if (pErr) { console.error(pErr.message); return jsonResponse({ error: "Could not load students." }, 500, headers); }
      students = (profs || []).map((p: any) => ({ ...p, class_name: p.form }));
    }

    const countByClass: Record<string, number> = {};
    for (const s of students) countByClass[s.class_name] = (countByClass[s.class_name] || 0) + 1;
    const classes = assignments.map((a: any) => ({
      class_name: a.class_name, subject: a.subject, semester: a.semester_name || "", academic_year: a.academic_year || "", department: a.department || "",
      student_count: countByClass[a.class_name] || 0,
    }));
    const currentSemester = assignments.find((a: any) => a.semester_name)?.semester_name || null;

    return jsonResponse({
      teacher: { ...teacher, email: teacher.email || user.email || "" },
      classes_count: classNames.length, students_count: students.length, pending_scores: 0,
      current_semester: currentSemester, classes, students,
      departments: academic.departments, semesters: academic.semesters,
      academic_years: academic.academic_years, subjects: academic.departments.flatMap((d: any) => d.subjects),
    }, 200, headers);
  }

const EXAM_STATUSES = ["Present", "Absent", "Excused", "Pending"] as const;
  type ExamStatus = typeof EXAM_STATUSES[number];
  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

  async function getResultSettings() {
    const { data: settings } = await adminClient.from("result_settings").select("id,name,assessment_max,examination_max,pass_mark,is_active").eq("is_active", true).order("created_at", { ascending: false }).limit(1).maybeSingle();
    const s: any = settings || { id: null, name: "Default ATI result policy", assessment_max: 30, examination_max: 70, pass_mark: null };
    let bands: any[] = [];
    if (s.id) {
      const { data } = await adminClient.from("result_grade_bands").select("grade_code,min_score,max_score,remark,display_order").eq("settings_id", s.id).order("min_score", { ascending: false });
      bands = data || [];
    }
    if (!bands.length) bands = [
      { grade_code: "A1", min_score: 75, max_score: 100, remark: "Excellent", display_order: 1 },
      { grade_code: "B2", min_score: 70, max_score: 74, remark: "Very Good", display_order: 2 },
      { grade_code: "B3", min_score: 65, max_score: 69, remark: "Good", display_order: 3 },
      { grade_code: "C4", min_score: 60, max_score: 64, remark: "Credit", display_order: 4 },
      { grade_code: "C5", min_score: 55, max_score: 59, remark: "Credit", display_order: 5 },
      { grade_code: "C6", min_score: 50, max_score: 54, remark: "Credit", display_order: 6 },
      { grade_code: "D7", min_score: 45, max_score: 49, remark: "Pass", display_order: 7 },
      { grade_code: "E8", min_score: 40, max_score: 44, remark: "Pass", display_order: 8 },
      { grade_code: "F9", min_score: 0, max_score: 39, remark: "Fail", display_order: 9 },
    ];
    return { ...s, assessment_max: Number(s.assessment_max ?? 30), examination_max: Number(s.examination_max ?? 70), bands };
  }

  function computeGrade(total: number | null, status: string, bands: any[]) {
    if (status !== "Present" || total === null || !Number.isFinite(total)) return null;
    const sorted = [...bands].sort((a, b) => Number(b.min_score) - Number(a.min_score));
    for (const b of sorted) { if (total >= Number(b.min_score) && total <= Number(b.max_score)) return String(b.grade_code || ""); }
    for (const b of sorted) if (total >= Number(b.min_score)) return String(b.grade_code || "");
    return sorted.length ? String(sorted[sorted.length - 1].grade_code || "F9") : null;
  }

  function normalizeExamStatus(value: unknown): ExamStatus | null {
    const raw = String(value ?? "").trim().toLowerCase();
    if (!raw) return null;
    for (const s of EXAM_STATUSES) if (s.toLowerCase() === raw) return s;
    return null;
  }
  function normalizeScore(value: unknown): number | null | "invalid" {
    if (value === null || value === undefined) return null;
    if (typeof value === "number") return Number.isFinite(value) ? value : "invalid";
    const text = String(value).trim();
    if (!text) return null;
    if (!/^-?\d+(\.\d+)?$/.test(text)) return "invalid";
    const n = Number(text);
    return Number.isFinite(n) ? n : "invalid";
  }
  async function logResultAction(actionName: string, entityType: string, entityId: string | null, details: Record<string, unknown>, scope?: { class_name?: string; subject?: string; semester_name?: string; academic_year?: string | null }) {
    try {
      await adminClient.from("result_audit_logs").insert({
        actor_user_id: user.id, actor_role: "teacher", action: actionName, entity_type: entityType, entity_id: entityId,
        class_name: scope?.class_name || null, subject: scope?.subject || null, semester_name: scope?.semester_name || null,
        academic_year: scope?.academic_year || null, details,
      });
    } catch (_e) {}
  }

  async function getAssignmentContext(className: string, subject: string, semesterName: string) {
    const assigns = await getAssignments();
    const forClass = assigns.filter((a: any) => String(a.class_name || "") === className);
    if (!forClass.length) return { ok: false, assignments: assigns, assignment: null };
    const assignedSubject = forClass.find((a: any) => String(a.subject || "") === subject && (String(a.semester_name || "") === (semesterName || "") || !a.semester_name));
    if (assignedSubject) return { ok: true, assignments: assigns, assignment: assignedSubject };
    const deptNames = [...new Set(forClass.map((a: any) => a.department).filter(Boolean))];
    if (!deptNames.length) return { ok: false, assignments: assigns, assignment: null };
    const { data: deptRows } = await adminClient.from("departments").select("id,name").in("name", deptNames);
    const deptIds = (deptRows || []).map((d: any) => d.id);
    if (!deptIds.length) return { ok: false, assignments: assigns, assignment: null };
    const { data: subjects } = await adminClient.from("department_subjects").select("subject_name").in("department_id", deptIds).eq("is_active", true);
    const ok = (subjects || []).some((s: any) => String(s.subject_name || "") === subject);
    return { ok, assignments: assigns, assignment: ok ? { ...forClass[0], subject, semester_name: semesterName, department_id: forClass[0].department_id || deptIds[0] || null } : null };
  }

  async function assertAssignment(className: string, subject: string, semesterName: string) {
    return (await getAssignmentContext(className, subject, semesterName)).ok;
  }

  async function getClassStudents(className: string) {
    const { data, error } = await adminClient.from("student_profiles")
      .select("user_id, student_id, full_name, department, department_id, form, current_level, programme")
      .eq("form", className).is("deleted_at", null).order("full_name", { ascending: true });
    if (error) return { error: "Could not load class students.", status: 500, students: [] as any[] };
    return { error: null, status: 200, students: (data || []) as any[] };
  }

  function encodeContext(payload: Record<string, unknown>) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(payload)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }
  function decodeContext(token: string) {
    try {
      const padded = token.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (token.length % 4)) % 4);
      return JSON.parse(decodeURIComponent(escape(atob(padded))));
    } catch { return null; }
  }
  async function sha256Hex(bytes: Uint8Array) {
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function buildTemplatePayload(className: string, subject: string, semesterName: string, academicYear: string | null) {
    const ctx = await getAssignmentContext(className, subject, semesterName);
    if (!ctx.ok) return { error: "You are not assigned to this class/subject/semester.", status: 403 };
    const classRes = await getClassStudents(className);
    if (classRes.error) return { error: classRes.error, status: classRes.status };
    const settings = await getResultSettings();
    const students = classRes.students;
    const userIds = students.map((s: any) => s.user_id);
    await ensureSemestersForStudents(semesterName, userIds);
    const { data: tRows } = userIds.length ? await adminClient.from("academic_semesters").select("id,user_id").in("user_id", userIds).eq("name", semesterName) : { data: [] as any[] };
    const semesterIds = (tRows || []).map((t: any) => t.id);
    let grades: any[] = [];
    if (semesterIds.length) {
      const { data: gRows } = await adminClient.from("student_grades").select("user_id,assessment_score,examination_score,examination_status").in("semester_id", semesterIds).eq("subject", subject);
      grades = gRows || [];
    }
    const byUser: Record<string, any> = {};
    for (const g of grades) byUser[g.user_id] = g;
    const token = encodeContext({
      v: 1, teacher_user_id: user.id, class_name: className, subject, semester_name: semesterName, academic_year: academicYear || null,
      department: ctx.assignment?.department || null, department_id: ctx.assignment?.department_id || null,
      assessment_max: settings.assessment_max, examination_max: settings.examination_max,
      student_ids: students.map((s: any) => s.student_id).filter(Boolean),
    });
    return { ctx, settings, students, byUser, token };
  }

  if (action === "download_result_template") {
    const className = String(body.class_name || "").trim();
    const subject = String(body.subject || "").trim();
    const semesterName = String(body.semester_name || "").trim();
    const academicYear = String(body.academic_year || "").trim() || null;
    if (!className || !subject || !semesterName) return jsonResponse({ error: "class_name, subject and semester_name are required." }, 400, headers);
    const built: any = await buildTemplatePayload(className, subject, semesterName, academicYear);
    if (built.error) return jsonResponse({ error: built.error }, built.status || 400, headers);
    const { settings, students, token } = built;
    const bytes = buildXlsxTemplate({
      sheetName: className.slice(0, 31) || "Results",
      students: students.map((s: any) => ({ studentId: String(s.student_id || ""), studentName: String(s.full_name || "") })),
      statusOptions: [...EXAM_STATUSES],
      assessmentMax: settings.assessment_max,
      examinationMax: settings.examination_max,
      gradeBands: settings.bands.map((b: any) => ({ grade: b.grade_code, min: Number(b.min_score) })),
      contextToken: token,
    });
    let binary = ""; for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const fileBase64 = btoa(binary);
    const safeName = (className + "_" + subject + "_" + semesterName).replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 120) + ".xlsx";
    await logResultAction("template_downloaded", "result_template", null, { file_name: safeName, row_count: students.length }, { class_name: className, subject, semester_name: semesterName, academic_year: academicYear });
    return jsonResponse({ ok: true, file_name: safeName, file_base64: fileBase64, content_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", row_count: students.length, settings: { assessment_max: settings.assessment_max, examination_max: settings.examination_max } }, 200, headers);
  }

  if (action === "list_scores") {
    const className = String(body.class_name || "").trim();
    const subject = String(body.subject || "").trim();
    const semesterName = String(body.semester_name || "").trim();
    if (!className || !subject || !semesterName) return jsonResponse({ error: "class_name, subject and semester_name are required." }, 400, headers);
    if (!(await assertAssignment(className, subject, semesterName))) return jsonResponse({ error: "You are not assigned to this class/subject/semester." }, 403, headers);
    const settings = await getResultSettings();
    const { data: profs, error: pErr } = await adminClient.from("student_profiles")
      .select("user_id, full_name, student_id").eq("form", className).is("deleted_at", null).order("full_name", { ascending: true });
    if (pErr) return jsonResponse({ error: "Could not load students." }, 500, headers);
    const students = profs || [];
    const userIds = students.map((s: any) => s.user_id);
    await ensureSemestersForStudents(semesterName, userIds);
    let semesters: any[] = [];
    if (userIds.length) {
      const { data: tRows, error: semesterErr } = await adminClient.from("academic_semesters").select("id, user_id, name").in("user_id", userIds).eq("name", semesterName);
      if (semesterErr) return jsonResponse({ error: "Could not load semesters." }, 500, headers);
      semesters = tRows || [];
    }
    const semesterIds = semesters.map((t: any) => t.id);
    let grades: any[] = [];
    if (semesterIds.length) {
      const { data: gRows, error: gErr } = await adminClient.from("student_grades")
        .select("id, user_id, semester_id, subject, assessment_score, examination_score, score, grade_code, examination_status, status, is_published, review_comment, upload_batch_id")
        .in("semester_id", semesterIds).eq("subject", subject);
      if (gErr) { console.error(gErr.message); return jsonResponse({ error: "Could not load grades." }, 500, headers); }
      grades = gRows || [];
    }
    const gradeByUser: Record<string, any> = {};
    for (const g of grades) gradeByUser[g.user_id] = g;
    const rows = students.map((s: any) => {
      const g = gradeByUser[s.user_id] || {};
      const status = g.status || (g.is_published ? "published" : "draft");
      return {
        user_id: s.user_id, student_id: s.student_id, full_name: s.full_name,
        assessment_score: g.assessment_score ?? null, examination_score: g.examination_score ?? null,
        score: g.score ?? null, grade_code: g.grade_code ?? null,
        examination_status: g.examination_status || "Present",
        status, review_comment: g.review_comment || null, upload_batch_id: g.upload_batch_id || null,
      };
    });
    return jsonResponse({ rows, settings: { assessment_max: settings.assessment_max, examination_max: settings.examination_max, bands: settings.bands } }, 200, headers);
  }

  async function upsertScores(rows: any[], className: string, subject: string, semesterName: string, mode: "draft" | "submit", opts?: { source?: string; uploadBatchId?: string | null; academicYear?: string | null }) {
    const ctx = await getAssignmentContext(className, subject, semesterName);
    if (!ctx.ok) return { error: "You are not assigned to this class/subject/semester.", status: 403 };
    if (!Array.isArray(rows) || !rows.length) return { error: "No score rows provided.", status: 400 };
    const settings = await getResultSettings();
    const { data: profs } = await adminClient.from("student_profiles").select("user_id").eq("form", className).is("deleted_at", null);
    const allowed = new Set((profs || []).map((p: any) => p.user_id));
    const userIds = rows.map((r: any) => String(r.user_id || "")).filter(Boolean);
    if (!userIds.length) return { error: "No valid rows.", status: 400 };
    for (const uid of userIds) if (!allowed.has(uid)) return { error: "One or more students are outside your assigned class.", status: 403 };

    const { data: tRows, error: tErr } = await adminClient.from("academic_semesters").select("id, user_id, name").in("user_id", userIds).eq("name", semesterName);
    if (tErr) { console.error(tErr.message); return { error: "Could not load semesters for these students.", status: 500 }; }
    const semesterByUser: Record<string, string> = {};
    for (const tr of (tRows || [])) semesterByUser[tr.user_id] = tr.id;
    const missingSemesters = userIds.filter((id) => !semesterByUser[id]);
    if (missingSemesters.length) {
      await ensureSemestersForStudents(semesterName, missingSemesters);
      const { data: newSemesters } = await adminClient.from("academic_semesters").select("id, user_id, name").in("user_id", missingSemesters).eq("name", semesterName);
      for (const tr of (newSemesters || []) as any[]) semesterByUser[tr.user_id] = tr.id;
    }
    if (userIds.some((id) => !semesterByUser[id])) return { error: "Could not initialize the selected semester for these students.", status: 500 };

    const semesterIds = Object.values(semesterByUser);
    const { data: existing } = await adminClient.from("student_grades").select("id,user_id,status,submitted_by,submitted_at,review_comment").in("semester_id", semesterIds).eq("subject", subject);
    const existingByUser: Record<string, any> = {};
    for (const g of (existing || [])) existingByUser[g.user_id] = g;

    const now = new Date().toISOString();
    const toUpsert: any[] = [];
    for (const row of rows) {
      const uid = String(row.user_id || "");
      const prev = existingByUser[uid];
      const prevStatus = prev?.status || "draft";
      if (prevStatus === "submitted" || prevStatus === "under_review" || prevStatus === "approved" || prevStatus === "published") continue;
      const ca = normalizeScore(row.assessment_score);
      const ex = normalizeScore(row.examination_score);
      if (ca === "invalid" || ex === "invalid") return { error: "Scores must be valid numbers.", status: 400 };
      const examStatus = normalizeExamStatus(row.examination_status || "Present") || "Present";
      if (ca !== null && (ca < 0 || ca > settings.assessment_max)) return { error: `Class score must be between 0 and ${settings.assessment_max}.`, status: 400 };
      if (examStatus === "Present") {
        if (ex === null) return { error: "Exam score is required when Examination Status is Present (0 is allowed).", status: 400 };
        if (ex < 0 || ex > settings.examination_max) return { error: `Exam score must be between 0 and ${settings.examination_max}.`, status: 400 };
      } else {
        if (ex !== null) return { error: `Exam score must be empty when Examination Status is ${examStatus}.`, status: 400 };
      }
      if (mode === "submit") {
        if (ca === null) return { error: "Class score is required before submitting for review.", status: 400 };
        if (examStatus === "Present" && ex === null) return { error: "Exam score is required for Present students before submitting for review.", status: 400 };
      }
      const total = (examStatus === "Present" && ca !== null && ex !== null) ? Number((ca + ex).toFixed(2)) : null;
      const gradeCode = computeGrade(total, examStatus, settings.bands);
      const nextStatus = mode === "submit" ? "submitted" : "draft";
      toUpsert.push({
        user_id: uid,
        semester_id: semesterByUser[uid],
        subject,
        assessment_score: ca,
        examination_score: ex,
        examination_status: examStatus,
        grade_code: gradeCode,
        status: nextStatus,
        source: opts?.source || "manual",
        upload_batch_id: opts?.uploadBatchId || null,
        submitted_by: mode === "submit" ? user.id : (prev?.submitted_by || null),
        submitted_at: mode === "submit" ? now : (prev?.submitted_at || null),
        review_comment: mode === "draft" ? (prevStatus === "rejected" ? prev?.review_comment : null) : null,
        is_published: false,
        updated_at: now,
      });
    }
    if (!toUpsert.length) return { error: "No editable rows to save. Submitted/approved/published rows are locked until rejected by HOD/Admin.", status: 400 };
    const { error: upErr } = await adminClient.from("student_grades").upsert(toUpsert, { onConflict: "user_id,semester_id,subject" });
    if (upErr) { console.error(upErr.message); return { error: "Could not save scores.", status: 500 }; }
    return { ok: true, saved: toUpsert.length, status: mode === "submit" ? "submitted" : "draft", assessment_max: settings.assessment_max, examination_max: settings.examination_max };
  }

  async function validateWorkbookUpload(payload: any) {
    const className = String(payload.class_name || "").trim();
    const subject = String(payload.subject || "").trim();
    const semesterName = String(payload.semester_name || "").trim();
    const academicYear = String(payload.academic_year || "").trim() || null;
    const fileName = String(payload.file_name || "results.xlsx").trim() || "results.xlsx";
    const fileBase64 = String(payload.file_base64 || "").trim();
    if (!className || !subject || !semesterName) return { error: "class_name, subject and semester_name are required.", status: 400 };
    if (!fileBase64) return { error: "Upload an .xlsx result file.", status: 400 };
    if (!/\.xlsx$/i.test(fileName)) return { error: "Only .xlsx Excel files are accepted.", status: 400 };
    const ctx = await getAssignmentContext(className, subject, semesterName);
    if (!ctx.ok) return { error: "You are not assigned to this class/subject/semester.", status: 403 };
    const classRes = await getClassStudents(className);
    if (classRes.error) return { error: classRes.error, status: classRes.status };
    const settings = await getResultSettings();
    const students = classRes.students;
    const studentById = new Map<string, any>();
    for (const st of students) { const id = String(st.student_id || "").trim(); if (id) studentById.set(id.toLowerCase(), st); }
    let bytes: Uint8Array;
    try {
      const clean = fileBase64.includes(",") ? (fileBase64.split(",").pop() || "") : fileBase64;
      const bin = atob(clean.replace(/-/g, "+").replace(/_/g, "/"));
      bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    } catch { return { error: "The uploaded file could not be read. Please upload the original .xlsx template.", status: 400 }; }
    if (!bytes.length || bytes.length > MAX_UPLOAD_BYTES) return { error: "The uploaded file is empty or exceeds the 5 MB size limit.", status: 400 };
    let parsed: any;
    try { parsed = await parseXlsx(bytes); } catch (e: any) { return { error: e?.message || "The uploaded file is not a valid .xlsx workbook.", status: 400 }; }
    if (parsed.hasMacro) return { error: "Macro-enabled workbooks are not accepted.", status: 400 };
    const context = decodeContext(parsed.contextToken || "");
    let tokenWarning: string | null = null;
    if (!context) {
      // Excel can strip custom defined names. Fall back to strict assignment+roster validation.
      tokenWarning = "Template context token was missing after Excel save; file was validated against the selected teacher assignment and class roster.";
    } else {
      const ctxErrors: string[] = [];
      if (String(context.teacher_user_id || "") !== String(user.id)) ctxErrors.push("This template was generated for a different teacher account.");
      if (String(context.class_name || "") !== className) ctxErrors.push("Template class does not match the selected class.");
      if (String(context.subject || "") !== subject) ctxErrors.push("Template subject does not match the selected subject.");
      if (String(context.semester_name || "") !== semesterName) ctxErrors.push("Template semester does not match the selected semester.");
      if (context.academic_year && academicYear && String(context.academic_year) !== academicYear) ctxErrors.push("Template academic year does not match the selected academic year.");
      if (ctxErrors.length) return { error: ctxErrors[0], status: 400, errors: ctxErrors.map((m) => ({ row: null, student_id: null, message: m })) };
    }
    const templateIds = Array.isArray(context?.student_ids) ? context.student_ids.map((v: any) => String(v || "").trim()).filter(Boolean) : students.map((s: any) => String(s.student_id || "").trim()).filter(Boolean);
    const templateSet = new Set(templateIds.map((v: string) => v.toLowerCase()));
    const seen = new Set<string>();
    const errors: Array<{ row: number | null; student_id?: string | null; student_name?: string | null; message: string }> = [];
    const rows: any[] = [];
    const headerRow = parsed.rows.find((r: any) => r.rowNumber === 1);
    const header = (name: string, col: string) => String(headerRow?.cells?.[col]?.value || "").trim().toLowerCase() === name.toLowerCase();
    const headerOk = header("Student ID", "A") && header("Student Name", "B") && header("Class Score", "C") && header("Examination Score", "D") && header("Examination Status", "E");
    if (!headerOk) errors.push({ row: 1, message: "Template headers are missing or changed. Download a fresh template and do not rename columns." });
    for (const row of parsed.rows) {
      if (row.rowNumber <= 1) continue;
      const studentId = String(row.cells["A"]?.value || "").trim();
      const studentName = String(row.cells["B"]?.value || "").trim();
      const caRaw = row.cells["C"]?.value ?? "";
      const exRaw = row.cells["D"]?.value ?? "";
      const statusRaw = String(row.cells["E"]?.value || "").trim();
      const totalRaw = String(row.cells["F"]?.value || "").trim();
      const gradeRaw = String(row.cells["G"]?.value || "").trim();
      const blank = !studentId && !studentName && !String(caRaw).trim() && !String(exRaw).trim() && !statusRaw && !totalRaw && !gradeRaw;
      if (blank) continue;
      if (!studentId) { errors.push({ row: row.rowNumber, student_id: null, student_name: studentName || null, message: "Student ID is missing." }); continue; }
      const key = studentId.toLowerCase();
      if (seen.has(key)) { errors.push({ row: row.rowNumber, student_id: studentId, student_name: studentName || null, message: "Duplicate Student ID found in the file." }); continue; }
      seen.add(key);
      const student = studentById.get(key);
      if (!student) { errors.push({ row: row.rowNumber, student_id: studentId, student_name: studentName || null, message: "Student ID does not exist in this school record." }); continue; }
      if (!templateSet.has(key)) { errors.push({ row: row.rowNumber, student_id: studentId, student_name: studentName || null, message: "Student is not part of the selected programme/class template." }); continue; }
      if (String(student.full_name || "").trim().toLowerCase() !== studentName.toLowerCase() && studentName) { errors.push({ row: row.rowNumber, student_id: studentId, student_name: studentName || null, message: "Student name does not match the official class record for this Student ID." }); continue; }
      const examStatus = normalizeExamStatus(statusRaw);
      if (!examStatus) { errors.push({ row: row.rowNumber, student_id: studentId, student_name: studentName || null, message: "Examination Status must be Present, Absent, Excused or Pending." }); continue; }
      const ca = normalizeScore(caRaw);
      const ex = normalizeScore(exRaw);
      if (ca === "invalid") { errors.push({ row: row.rowNumber, student_id: studentId, student_name: studentName || null, message: "Class Score must be a number." }); continue; }
      if (ex === "invalid") { errors.push({ row: row.rowNumber, student_id: studentId, student_name: studentName || null, message: "Examination Score must be a number." }); continue; }
      if (ca === null) { errors.push({ row: row.rowNumber, student_id: studentId, student_name: studentName || null, message: "Class Score is required." }); continue; }
      if (ca < 0 || ca > settings.assessment_max) { errors.push({ row: row.rowNumber, student_id: studentId, student_name: studentName || null, message: `Class Score must be between 0 and ${settings.assessment_max}.` }); continue; }
      if (examStatus === "Present") {
        if (ex === null) { errors.push({ row: row.rowNumber, student_id: studentId, student_name: studentName || null, message: "Examination Score is required when Examination Status is Present (0 is allowed)." }); continue; }
        if (ex < 0 || ex > settings.examination_max) { errors.push({ row: row.rowNumber, student_id: studentId, student_name: studentName || null, message: `Examination Score must be between 0 and ${settings.examination_max}.` }); continue; }
      } else {
        if (ex !== null) { errors.push({ row: row.rowNumber, student_id: studentId, student_name: studentName || null, message: `Examination Score must be empty when Examination Status is ${examStatus}.` }); continue; }
      }
      const total = (examStatus === "Present" && ex !== null) ? Number((ca + ex).toFixed(2)) : null;
      const gradeCode = computeGrade(total, examStatus, settings.bands);
      rows.push({ row_number: row.rowNumber, user_id: student.user_id, student_id: String(student.student_id || ""), full_name: String(student.full_name || ""), assessment_score: ca, examination_score: ex, examination_status: examStatus, score: total, grade_code: gradeCode });
    }
    for (const id of templateIds) {
      if (!seen.has(id.toLowerCase())) {
        const st = studentById.get(id.toLowerCase());
        errors.push({ row: null, student_id: id, student_name: st?.full_name || null, message: "Student is missing from the uploaded file. Every class student must be included." });
      }
    }
    const userIds = rows.map((r) => r.user_id);
    await ensureSemestersForStudents(semesterName, userIds);
    const { data: tRows } = userIds.length ? await adminClient.from("academic_semesters").select("id,user_id").in("user_id", userIds).eq("name", semesterName) : { data: [] as any[] };
    const semesterIds = (tRows || []).map((t: any) => t.id);
    if (semesterIds.length) {
      const { data: existing } = await adminClient.from("student_grades").select("user_id,status").in("semester_id", semesterIds).eq("subject", subject);
      for (const g of (existing || []) as any[]) {
        const st = String(g.status || "draft");
        if (["submitted", "under_review", "approved", "published"].includes(st)) {
          const row = rows.find((r) => r.user_id === g.user_id);
          if (row) errors.push({ row: row.row_number, student_id: row.student_id, student_name: row.full_name, message: `Existing ${subject} result is ${st} and locked. It cannot be overwritten by upload.` });
        }
      }
    }
    const summary = { total_students: templateIds.length, valid_rows: rows.length, error_count: errors.length, present_count: rows.filter((r) => r.examination_status === "Present").length, absent_count: rows.filter((r) => r.examination_status === "Absent").length, excused_count: rows.filter((r) => r.examination_status === "Excused").length, pending_count: rows.filter((r) => r.examination_status === "Pending").length, assessment_max: settings.assessment_max, examination_max: settings.examination_max, warning: tokenWarning };
    return { ok: errors.length === 0, status: 200, class_name: className, subject, semester_name: semesterName, academic_year: academicYear, file_name: fileName, file_size_bytes: bytes.length, file_sha256: await sha256Hex(bytes), template_context: parsed.contextToken || null, rows, errors, summary, settings, department: ctx.assignment?.department || null, department_id: ctx.assignment?.department_id || null, warning: tokenWarning };
  }

  async function upsertBatchFromValidation(validation: any, status: string, batchId?: string | null) {
    const now = new Date().toISOString();
    const payload: any = { teacher_user_id: user.id, department: validation.department || null, department_id: validation.department_id || null, class_name: validation.class_name, subject: validation.subject, semester_name: validation.semester_name, academic_year: validation.academic_year || null, file_name: validation.file_name, file_size_bytes: validation.file_size_bytes, file_sha256: validation.file_sha256, template_context: validation.template_context, status, row_count: validation.summary?.total_students || validation.rows?.length || 0, valid_row_count: validation.rows?.length || 0, error_count: validation.errors?.length || 0, errors_json: validation.errors || [], summary_json: validation.summary || {}, parsed_rows_json: validation.rows || [], updated_at: now };
    if (status === "Draft") { payload.hod_comment = null; payload.admin_comment = null; }
    if (status === "Submitted to HOD") { payload.submitted_to_hod_at = now; payload.submitted_to_hod_by = user.id; }
    if (batchId) {
      const { data, error } = await adminClient.from("result_upload_batches").update(payload).eq("id", batchId).eq("teacher_user_id", user.id).select("id,status").single();
      if (error) return { error: "Could not update upload batch.", status: 500 };
      return { batch: data };
    }
    const { data, error } = await adminClient.from("result_upload_batches").insert({ ...payload, created_at: now }).select("id,status").single();
    if (error) { console.error(error.message); return { error: "Could not save upload batch.", status: 500 }; }
    return { batch: data };
  }

  if (action === "validate_result_upload") {
    const result: any = await validateWorkbookUpload(body);
    if (result.error && !result.summary) return jsonResponse({ error: result.error, errors: result.errors || [] }, result.status || 400, headers);
    await logResultAction("upload_validated", "result_upload", null, { file_name: result.file_name, ok: result.ok, summary: result.summary, error_count: result.errors?.length || 0 }, { class_name: result.class_name, subject: result.subject, semester_name: result.semester_name, academic_year: result.academic_year });
    return jsonResponse({ ok: result.ok, errors: result.errors, summary: result.summary, rows: result.rows, file_name: result.file_name, file_sha256: result.file_sha256, settings: { assessment_max: result.settings.assessment_max, examination_max: result.settings.examination_max } }, 200, headers);
  }

  if (action === "save_result_upload_draft" || action === "submit_result_upload") {
    const validation: any = await validateWorkbookUpload(body);
    if (validation.error && !validation.summary) return jsonResponse({ error: validation.error, errors: validation.errors || [] }, validation.status || 400, headers);
    if (!validation.ok) return jsonResponse({ error: "The uploaded file has validation errors. Fix them and upload again.", errors: validation.errors, summary: validation.summary }, 400, headers);
    const mode = action === "submit_result_upload" ? "submit" : "draft";
    const save: any = await upsertScores(validation.rows, validation.class_name, validation.subject, validation.semester_name, mode, { source: "excel_upload", academicYear: validation.academic_year });
    if (save.error) return jsonResponse({ error: save.error }, save.status || 400, headers);
    const batchRes: any = await upsertBatchFromValidation(validation, mode === "submit" ? "Submitted to HOD" : "Draft", String(body.batch_id || "") || null);
    if (batchRes.error) return jsonResponse({ error: batchRes.error }, batchRes.status || 500, headers);
    const batchId = batchRes.batch.id;
    const { data: profs2 } = await adminClient.from("student_profiles").select("user_id").eq("form", validation.class_name).is("deleted_at", null);
    const userIds2 = (profs2 || []).map((p: any) => p.user_id);
    const { data: tRows2 } = userIds2.length ? await adminClient.from("academic_semesters").select("id").in("user_id", userIds2).eq("name", validation.semester_name) : { data: [] as any[] };
    const semesterIds2 = (tRows2 || []).map((t: any) => t.id);
    if (semesterIds2.length) {
      await adminClient.from("student_grades").update({ upload_batch_id: batchId, source: "excel_upload", updated_at: new Date().toISOString() }).in("semester_id", semesterIds2).eq("subject", validation.subject).in("user_id", validation.rows.map((r: any) => r.user_id));
    }
    await logResultAction(mode === "submit" ? "upload_submitted" : "upload_saved_draft", "result_upload_batch", batchId, { file_name: validation.file_name, summary: validation.summary }, { class_name: validation.class_name, subject: validation.subject, semester_name: validation.semester_name, academic_year: validation.academic_year });
    return jsonResponse({ ok: true, batch_id: batchId, status: mode === "submit" ? "Submitted to HOD" : "Draft", saved: save.saved, summary: validation.summary }, 200, headers);
  }

  if (action === "list_result_uploads") {
    const { data, error } = await adminClient.from("result_upload_batches").select("id,class_name,subject,semester_name,academic_year,file_name,status,row_count,valid_row_count,error_count,summary_json,hod_comment,admin_comment,created_at,updated_at,submitted_to_hod_at").eq("teacher_user_id", user.id).order("created_at", { ascending: false }).limit(50);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not load upload history." }, 500, headers); }
    return jsonResponse({ uploads: data || [] }, 200, headers);
  }

  if (action === "get_result_upload") {
    const id = String(body.batch_id || "").trim();
    if (!isUuid(id)) return jsonResponse({ error: "A valid batch_id is required." }, 400, headers);
    const { data, error } = await adminClient.from("result_upload_batches").select("*").eq("id", id).eq("teacher_user_id", user.id).maybeSingle();
    if (error || !data) return jsonResponse({ error: "Upload batch not found." }, 404, headers);
    return jsonResponse({ batch: data }, 200, headers);
  }

  if (action === "list_submitted_results") {
    const assignments = await getAssignments();
    const scopeKey = (className: string, subject: string, semesterName: string) =>
      [className, subject, semesterName].map((v) => String(v || "").trim().toLowerCase()).join("|");
    const scopes = new Map<string, any>();
    for (const a of assignments) {
      if (!a.class_name || !a.subject || !a.semester_name) continue;
      const key = scopeKey(a.class_name, a.subject, a.semester_name);
      if (!scopes.has(key)) scopes.set(key, a);
    }
    const classNames = [...new Set(assignments.map((a: any) => a.class_name).filter(Boolean))];
    const semesterNames = [...new Set(assignments.map((a: any) => a.semester_name).filter(Boolean))];

    const { data: batchRows, error: batchErr } = await adminClient
      .from("result_upload_batches")
      .select("id,class_name,subject,semester_name,academic_year,file_name,status,row_count,valid_row_count,error_count,summary_json,hod_comment,admin_comment,created_at,updated_at,submitted_to_hod_at")
      .eq("teacher_user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (batchErr) { console.error(batchErr.message); return jsonResponse({ error: "Could not load submitted batches." }, 500, headers); }
    const batches = (batchRows || []).filter((b: any) =>
      scopes.has(scopeKey(b.class_name, b.subject, b.semester_name)) &&
      b.status !== "Draft" && b.status !== "Failed Validation");

    let profiles: any[] = [];
    if (classNames.length) {
      const { data: pRows } = await adminClient.from("student_profiles")
        .select("user_id, full_name, student_id, form").in("form", classNames).is("deleted_at", null).limit(2000);
      profiles = (pRows || []) as any[];
    }
    const profileByUser: Record<string, any> = {};
    for (const p of profiles) profileByUser[p.user_id] = p;

    let semesterRows: any[] = [];
    if (semesterNames.length) {
      const { data: sRows } = await adminClient.from("academic_semesters")
        .select("id, user_id, name").in("name", semesterNames).limit(2000);
      semesterRows = (sRows || []) as any[];
    }
    const semesterById: Record<string, any> = {};
    for (const s of semesterRows) semesterById[s.id] = s;

    const chunk = <T,>(arr: T[], size: number): T[][] => {
      const out: T[][] = [];
      for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
      return out;
    };
    const gradeRows: any[] = [];
    for (const ids of chunk(Object.keys(semesterById), 150)) {
      const { data: gRows, error: gErr } = await adminClient.from("student_grades")
        .select("id,user_id,semester_id,subject,assessment_score,examination_score,score,grade_code,examination_status,status,is_published,review_comment,upload_batch_id,updated_at,published_at")
        .in("semester_id", ids).neq("status", "draft").limit(2000);
      if (gErr) { console.error(gErr.message); return jsonResponse({ error: "Could not load submitted results." }, 500, headers); }
      gradeRows.push(...(gRows || []));
    }

    const groupMap = new Map<string, any>();
    for (const g of gradeRows) {
      const profile = profileByUser[g.user_id];
      const semester = semesterById[g.semester_id];
      if (!profile || !semester) continue;
      const key = scopeKey(profile.form, g.subject, semester.name);
      const assignment = scopes.get(key);
      if (!assignment) continue;
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          key, class_name: assignment.class_name, subject: assignment.subject,
          semester_name: assignment.semester_name, academic_year: assignment.academic_year || "",
          department: assignment.department || "", status: null, status_source: "grades",
          hod_comment: "", admin_comment: "", updated_at: null, rows: [],
        });
      }
      groupMap.get(key).rows.push({
        user_id: g.user_id, student_id: profile.student_id, full_name: profile.full_name,
        assessment_score: g.assessment_score ?? null, examination_score: g.examination_score ?? null,
        score: g.score ?? null, grade_code: g.grade_code ?? null,
        examination_status: g.examination_status || "Present",
        status: g.status || (g.is_published ? "published" : "draft"),
        review_comment: g.review_comment || null, updated_at: g.updated_at || null,
      });
    }

    const sortedBatches = [...batches].sort((a: any, b: any) => String(a.created_at || "").localeCompare(String(b.created_at || "")));
    for (const b of sortedBatches) {
      const key = scopeKey(b.class_name, b.subject, b.semester_name);
      if (!scopes.has(key)) continue;
      if (!groupMap.has(key)) {
        const assignment = scopes.get(key);
        groupMap.set(key, {
          key, class_name: assignment.class_name, subject: assignment.subject,
          semester_name: assignment.semester_name, academic_year: b.academic_year || assignment.academic_year || "",
          department: assignment.department || "", status: b.status, status_source: "batch",
          hod_comment: b.hod_comment || "", admin_comment: b.admin_comment || "",
          updated_at: b.updated_at || b.created_at, rows: [],
        });
      }
      const grp = groupMap.get(key);
      grp.status = b.status;
      grp.status_source = "batch";
      grp.hod_comment = b.hod_comment || grp.hod_comment;
      grp.admin_comment = b.admin_comment || grp.admin_comment;
      grp.updated_at = b.updated_at || b.created_at || grp.updated_at;
      if (b.academic_year) grp.academic_year = b.academic_year;
    }

    const groups = [...groupMap.values()].map((grp) => {
      grp.rows.sort((a: any, b: any) => String(a.full_name || "").localeCompare(String(b.full_name || "")));
      const numeric = grp.rows.map((r: any) => Number(r.score)).filter((n: number) => Number.isFinite(n));
      grp.student_count = grp.rows.length;
      grp.average_score = numeric.length ? Number((numeric.reduce((s: number, n: number) => s + n, 0) / numeric.length).toFixed(1)) : null;
      if (!grp.status) {
        const statuses = grp.rows.map((r: any) => String(r.status || "").toLowerCase());
        grp.status = statuses.includes("published") ? "published"
          : statuses.includes("approved") ? "approved"
          : statuses.includes("under_review") ? "under_review"
          : statuses.includes("submitted") ? "submitted"
          : statuses.includes("rejected") ? "rejected" : "submitted";
      }
      return grp;
    }).sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || ""))
      || a.class_name.localeCompare(b.class_name) || a.subject.localeCompare(b.subject));

    return jsonResponse({ groups, batches, options: await getAcademicOptions(assignments) }, 200, headers);
  }

  if (action === "save_scores" || action === "submit_scores") {
    const className = String(body.class_name || (Array.isArray(body.rows) && body.rows[0]?.class_name) || "").trim();
    const subject = String(body.subject || (Array.isArray(body.rows) && body.rows[0]?.subject) || "").trim();
    const semesterName = String(body.semester_name || (Array.isArray(body.rows) && body.rows[0]?.semester_name) || "").trim();
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (!className || !subject || !semesterName) return jsonResponse({ error: "class_name, subject and semester_name are required." }, 400, headers);
    const out = await upsertScores(rows, className, subject, semesterName, action === "submit_scores" ? "submit" : "draft");
    if (out.error) return jsonResponse({ error: out.error }, out.status || 400, headers);
    return jsonResponse(out, 200, headers);
  }

  if (action === "get_student_profile") {
    const studentUserId = String(body.user_id || "").trim();
    if (!isUuid(studentUserId)) return jsonResponse({ error: "A valid student ID is required." }, 400, headers);
    // must belong to an assigned class
    const assignments = await getAssignments();
    const classNames = new Set(assignments.map((a: any) => a.class_name));
    const { data: profile } = await adminClient.from("student_profiles").select("*").eq("user_id", studentUserId).is("deleted_at", null).maybeSingle();
    if (!profile) return jsonResponse({ error: "Student not found." }, 404, headers);
    if (!profile.form || !classNames.has(profile.form)) return jsonResponse({ error: "You are not allowed to view this student profile." }, 403, headers);
    return jsonResponse({ profile }, 200, headers);
  }

  return jsonResponse({ error: "Unknown action." }, 400, headers);
});
