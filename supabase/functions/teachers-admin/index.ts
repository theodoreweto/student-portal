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
    .from("teachers").select("user_id, full_name, email, phone, is_active, status, department, approval_status, rejected_reason").eq("user_id", user.id).maybeSingle();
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
      .from("teacher_class_assignments").select("id, class_name, subject, term_name, department, academic_year, is_active")
      .eq("teacher_user_id", user.id).order("class_name", { ascending: true });
    if (error) {
      const fb = await adminClient
        .from("teacher_class_assignments").select("id, class_name, subject, term_name, department")
        .eq("teacher_user_id", user.id).order("class_name", { ascending: true });
      data = fb.data as any; error = fb.error as any;
    }
    if (error) { console.error(error.message); return []; }
    return (data || []).filter((a: any) => a.is_active !== false);
  }

  async function ensureTermsForStudents(termName: string, userIds: string[]) {
    const map: Record<string, string> = {};
    const ids = [...new Set(userIds.filter(Boolean))];
    if (!termName || !ids.length) return map;
    const { data: existing } = await adminClient.from("academic_terms")
      .select("id, user_id").in("user_id", ids).eq("name", termName);
    for (const row of (existing || []) as any[]) map[row.user_id] = row.id;
    const missing = ids.filter((id) => !map[id]);
    if (missing.length) {
      const { data: currentRows } = await adminClient.from("academic_terms")
        .select("user_id").in("user_id", missing).eq("is_current", true);
      const hasCurrent = new Set((currentRows || []).map((r: any) => r.user_id));
      const { error } = await adminClient.from("academic_terms")
        .upsert(missing.map((uid) => ({ user_id: uid, name: termName, week: 1, total_weeks: 1, is_current: !hasCurrent.has(uid) })),
          { onConflict: "user_id,name", ignoreDuplicates: true });
      if (error) console.error("ensureTermsForStudents", error.message);
      const { data: refetched } = await adminClient.from("academic_terms")
        .select("id, user_id").in("user_id", ids).eq("name", termName);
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
    const { data: termRows } = await adminClient.from("academic_terms").select("name").limit(500);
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
      terms: collect(...assignments.map((a: any) => a.term_name), ...(termRows || []).map((t: any) => t.name), "First Term", "Second Term", "Third Term"),
      academic_years: collect(...assignments.map((a: any) => a.academic_year), ...(deptClassRows || []).map((c: any) => c.academic_year), `${currentYear}/${currentYear + 1}`),
      assignments: assignments.map((a: any) => ({ class_name: a.class_name, subject: a.subject, term_name: a.term_name || "", academic_year: a.academic_year || "", department: a.department || "" })),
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
      class_name: a.class_name, subject: a.subject, term: a.term_name || "", academic_year: a.academic_year || "", department: a.department || "",
      student_count: countByClass[a.class_name] || 0,
    }));
    const currentTerm = assignments.find((a: any) => a.term_name)?.term_name || null;

    return jsonResponse({
      teacher: { ...teacher, email: teacher.email || user.email || "" },
      classes_count: classNames.length, students_count: students.length, pending_scores: 0,
      current_term: currentTerm, classes, students,
      departments: academic.departments, terms: academic.terms,
      academic_years: academic.academic_years, subjects: academic.departments.flatMap((d: any) => d.subjects),
    }, 200, headers);
  }

  async function assertAssignment(className: string, subject: string, termName: string) {
    const assigns = await getAssignments();
    const forClass = assigns.filter((a: any) => String(a.class_name || "") === className);
    if (!forClass.length) return false;
    const assignedSubject = forClass.some((a: any) => String(a.subject || "") === subject && String(a.term_name || "") === (termName || ""));
    if (assignedSubject) return true;
    // A teacher assigned to a class may enter scores for active subjects of that class's department.
    const deptNames = [...new Set(forClass.map((a: any) => a.department).filter(Boolean))];
    if (!deptNames.length) return false;
    const { data: deptRows } = await adminClient.from("departments").select("id").in("name", deptNames);
    const deptIds = (deptRows || []).map((d: any) => d.id);
    if (!deptIds.length) return false;
    const { data: subjects } = await adminClient.from("department_subjects").select("subject_name")
      .in("department_id", deptIds).eq("is_active", true);
    return (subjects || []).some((s: any) => String(s.subject_name || "") === subject);
  }

  if (action === "list_scores") {
    const className = String(body.class_name || "").trim();
    const subject = String(body.subject || "").trim();
    const termName = String(body.term_name || "").trim();
    if (!className || !subject || !termName) return jsonResponse({ error: "class_name, subject and term_name are required." }, 400, headers);
    if (!(await assertAssignment(className, subject, termName))) return jsonResponse({ error: "You are not assigned to this class/subject/term." }, 403, headers);

    const { data: profs, error: pErr } = await adminClient.from("student_profiles")
      .select("user_id, full_name, student_id").eq("form", className).is("deleted_at", null).order("full_name", { ascending: true });
    if (pErr) return jsonResponse({ error: "Could not load students." }, 500, headers);
    const students = profs || [];
    const userIds = students.map((s: any) => s.user_id);
    await ensureTermsForStudents(termName, userIds);

    let terms: any[] = [];
    if (userIds.length) {
      const { data: tRows, error: termErr } = await adminClient.from("academic_terms").select("id, user_id, name").in("user_id", userIds).eq("name", termName);
      if (termErr) return jsonResponse({ error: "Could not load terms." }, 500, headers);
      terms = tRows || [];
    }
    const termByUser: Record<string, string> = {};
    for (const t of terms) termByUser[t.user_id] = t.id;
    const termIds = terms.map((t: any) => t.id);

    let grades: any[] = [];
    if (termIds.length) {
      const { data: gRows, error: gErr } = await adminClient.from("student_grades")
        .select("id, user_id, term_id, subject, assessment_score, examination_score, score, status, is_published, review_comment")
        .in("term_id", termIds).eq("subject", subject);
      if (gErr) return jsonResponse({ error: "Could not load grades." }, 500, headers);
      grades = gRows || [];
    }
    const gradeByUser: Record<string, any> = {};
    for (const g of grades) gradeByUser[g.user_id] = g;

    const rows = students.map((s: any) => {
      const g = gradeByUser[s.user_id] || {};
      const status = g.status || (g.is_published ? "published" : "draft");
      return {
        user_id: s.user_id, full_name: s.full_name, student_id: s.student_id,
        term_id: termByUser[s.user_id] || null,
        assessment_score: g.assessment_score ?? null, examination_score: g.examination_score ?? null,
        score: g.score ?? null, status, review_comment: g.review_comment || null,
      };
    });
    return jsonResponse({ rows }, 200, headers);
  }


  async function upsertScores(rows: any[], className: string, subject: string, termName: string, mode: "draft" | "submit") {
    if (!(await assertAssignment(className, subject, termName))) return { error: "You are not assigned to this class/subject/term.", status: 403 };
    if (!Array.isArray(rows) || !rows.length) return { error: "No score rows provided.", status: 400 };
    const { data: profs } = await adminClient.from("student_profiles").select("user_id").eq("form", className).is("deleted_at", null);
    const allowed = new Set((profs || []).map((p: any) => p.user_id));
    const userIds = rows.map((r: any) => String(r.user_id || "")).filter(Boolean);
    if (!userIds.length) return { error: "No valid rows.", status: 400 };
    for (const uid of userIds) if (!allowed.has(uid)) return { error: "One or more students are outside your assigned class.", status: 403 };

    const { data: tRows, error: tErr } = await adminClient.from("academic_terms").select("id, user_id, name").in("user_id", userIds).eq("name", termName);
    if (tErr) { console.error(tErr.message); return { error: "Could not load terms for these students.", status: 500 }; }
    const termByUser: Record<string, string> = {};
    for (const tr of (tRows || [])) termByUser[tr.user_id] = tr.id;
    const missingTerms = userIds.filter((id) => !termByUser[id]);
    if (missingTerms.length) {
      await ensureTermsForStudents(termName, missingTerms);
      const { data: newTerms } = await adminClient.from("academic_terms")
        .select("id, user_id, name").in("user_id", missingTerms).eq("name", termName);
      for (const tr of (newTerms || []) as any[]) termByUser[tr.user_id] = tr.id;
    }
    if (userIds.some((id) => !termByUser[id])) return { error: "Could not initialize the selected term for these students.", status: 500 };

    const termIds = Object.values(termByUser);
    const { data: existing } = await adminClient.from("student_grades").select("id,user_id,status").in("term_id", termIds).eq("subject", subject);
    const existingByUser: Record<string, any> = {};
    for (const g of (existing || [])) existingByUser[g.user_id] = g;

    const now = new Date().toISOString();
    const toUpsert: any[] = [];
    for (const row of rows) {
      const uid = String(row.user_id || "");
      const prev = existingByUser[uid];
      const prevStatus = prev?.status || "draft";
      if (prevStatus === "submitted" || prevStatus === "under_review" || prevStatus === "approved" || prevStatus === "published") {
        // teacher cannot overwrite locked rows; skip silently unless no editable rows remain
        continue;
      }
      const caRaw = row.assessment_score;
      const exRaw = row.examination_score;
      const ca = (caRaw === null || caRaw === "" || caRaw === undefined) ? null : Number(caRaw);
      const ex = (exRaw === null || exRaw === "" || exRaw === undefined) ? null : Number(exRaw);
      if (ca !== null && (!Number.isFinite(ca) || ca < 0 || ca > 30)) return { error: "Class score must be between 0 and 30.", status: 400 };
      if (ex !== null && (!Number.isFinite(ex) || ex < 0 || ex > 70)) return { error: "Exam score must be between 0 and 70.", status: 400 };
      if (mode === "submit" && (ca === null || ex === null)) return { error: "All class and exam scores are required before submitting for review.", status: 400 };
      const nextStatus = mode === "submit" ? "submitted" : "draft";
      toUpsert.push({
        user_id: uid,
        term_id: termByUser[uid],
        subject,
        assessment_score: ca,
        examination_score: ex,
        status: nextStatus,
        submitted_by: mode === "submit" ? user.id : (prev?.submitted_by || null),
        submitted_at: mode === "submit" ? now : (prev?.submitted_at || null),
        review_comment: mode === "draft" ? (prevStatus === "rejected" ? prev?.review_comment : null) : null,
        is_published: false,
        updated_at: now,
      });
    }
    if (!toUpsert.length) return { error: "No editable rows to save. Submitted/approved/published rows are locked until rejected by HOD.", status: 400 };

    const { error: upErr } = await adminClient.from("student_grades").upsert(toUpsert, { onConflict: "user_id,term_id,subject" });
    if (upErr) { console.error(upErr.message); return { error: "Could not save scores.", status: 500 }; }
    return { ok: true, saved: toUpsert.length, status: mode === "submit" ? "submitted" : "draft" };
  }

  if (action === "save_scores" || action === "submit_scores") {
    const className = String(body.class_name || (Array.isArray(body.rows) && body.rows[0]?.class_name) || "").trim();
    const subject = String(body.subject || (Array.isArray(body.rows) && body.rows[0]?.subject) || "").trim();
    const termName = String(body.term_name || (Array.isArray(body.rows) && body.rows[0]?.term_name) || "").trim();
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (!className || !subject || !termName) return jsonResponse({ error: "class_name, subject and term_name are required." }, 400, headers);
    const out = await upsertScores(rows, className, subject, termName, action === "submit_scores" ? "submit" : "draft");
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
