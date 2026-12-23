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

  async function notify(payload: {
    recipient_role: string;
    recipient_user_id?: string | null;
    recipient_department?: string | null;
    event_type: string;
    title: string;
    body: string;
    link_view?: string | null;
    related_entity_type?: string | null;
    related_entity_id?: string | null;
  }) {
    try {
      await adminClient.from("notifications").insert({
        recipient_role: payload.recipient_role,
        recipient_user_id: payload.recipient_user_id || null,
        recipient_department: payload.recipient_department || null,
        event_type: payload.event_type,
        title: payload.title,
        body: payload.body,
        link_view: payload.link_view || null,
        related_entity_type: payload.related_entity_type || null,
        related_entity_id: payload.related_entity_id || null,
      });
    } catch (nErr) {
      console.error("notification insert failed", (nErr as any)?.message);
    }
  }

  function notifyAdmins(payload: { event_type: string; title: string; body: string; link_view?: string; related_entity_type?: string; related_entity_id?: string }) {
    return notify({ recipient_role: "admin", ...payload });
  }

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
    const dept = hodDept();
    const classNames = [...new Set(assignments.map((a: any) => a.class_name).filter(Boolean))];
    let q = adminClient.from("student_profiles").select("user_id, full_name, student_id, form, department, programme, deleted_at")
      .is("deleted_at", null).order("full_name", { ascending: true });
    if (dept) q = q.or(`department.eq.${dept},form.in.(${classNames.length ? classNames.map((c:string)=>`"${c}"`).join(',') : '"__none__"'})`);
    let { data: students } = await q;
    if (!students) students = [];
    if (!students.length && classNames.length) {
      const { data } = await adminClient.from("student_profiles")
        .select("user_id, full_name, student_id, form, department, programme, deleted_at")
        .in("form", classNames).is("deleted_at", null).order("full_name", { ascending: true });
      students = data || [];
    }
    if (!dept && !classNames.length) return [];
    return students.map((p: any) => ({ ...p, class_name: p.form }));
  }

  async function listDeptClasses(includeInactive = false) {
    const deptId = hod?.department_id as string | undefined;
    if (!deptId) return [] as any[];
    let q = adminClient.from("department_classes")
      .select("id, name, academic_year, level, stream, capacity, status, is_active, created_at, updated_at")
      .eq("department_id", deptId).order("name", { ascending: true });
    if (!includeInactive) q = q.neq("status", "archived");
    let { data, error } = await q;
    if (error) {
      const fb = await adminClient.from("department_classes").select("id, name, academic_year, is_active, created_at").eq("department_id", deptId).order("name", { ascending: true });
      if (fb.error) { console.error("listDeptClasses:", fb.error.message); return [] as any[]; }
      data = (fb.data || []).map((c: any) => ({ ...c, status: c.is_active === false ? "inactive" : "active", level: null, stream: null, updated_at: c.created_at }));
    }
    const rows = (data || []).map((c: any) => { const status = c.status || (c.is_active === false ? "inactive" : "active"); return { ...c, status, is_active: status === "active" }; });
    return includeInactive ? rows : rows.filter((c: any) => c.status !== "archived");
  }

  async function classUsage(name: string) {
    const className = String(name || "").trim();
    const [assignRes, studentRes, reqRes, gradeRes] = await Promise.all([
      adminClient.from("teacher_class_assignments").select("id", { count: "exact", head: true }).eq("class_name", className),
      adminClient.from("student_profiles").select("user_id", { count: "exact", head: true }).eq("form", className).is("deleted_at", null),
      adminClient.from("student_account_requests").select("id", { count: "exact", head: true }).eq("class_name", className).neq("status", "rejected"),
      adminClient.from("student_profiles").select("user_id").eq("form", className).is("deleted_at", null).limit(200),
    ]);
    let resultCount = 0;
    const ids = (gradeRes.data || []).map((r: any) => r.user_id).filter(Boolean);
    if (ids.length) { const { count } = await adminClient.from("student_grades").select("id", { count: "exact", head: true }).in("user_id", ids); resultCount = count || 0; }
    return { assignments: assignRes.count || 0, students: studentRes.count || 0, student_requests: reqRes.count || 0, results: resultCount };
  }

  async function activeClassNameAllowed(name: string) {
    const n = String(name || "").trim().toLowerCase();
    if (!n) return false;
    const classes = await listDeptClasses(true);
    if (!classes.length) return true; // legacy fallback when no class records exist
    return classes.some((c: any) => String(c.name || "").trim().toLowerCase() === n && c.status === "active");
  }
  function inDeptClass(className: string, assignments: any[]) {
    return assignments.some((a: any) => a.class_name === className);
  }

  if (action === "me") {
    return jsonResponse({ hod: { ...hod, email: hod.email || user.email || "" } }, 200, headers);
  }

  if (action === "list_classes") {
    if (!hod?.department_id) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const classes = await listDeptClasses(true);
    const enriched = [];
    for (const c of classes) enriched.push({ ...c, usage: await classUsage(c.name) });
    return jsonResponse({ classes: enriched }, 200, headers);
  }

  if (action === "create_class") {
    if (!hod?.department_id) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const name = String(body.name || "").trim();
    const academicYear = String(body.academic_year || "").trim() || null;
    const level = String(body.level || body.class_level || "").trim() || null;
    const stream = String(body.stream || "").trim() || null;
    const capacityRaw = body.capacity;
    const capacity = (capacityRaw === "" || capacityRaw == null) ? null : Number(capacityRaw);
    if (capacity != null && (!Number.isFinite(capacity) || capacity < 0 || !Number.isInteger(capacity))) return jsonResponse({ error: "Class capacity must be a whole number." }, 400, headers);
    const status = ["active","inactive","archived"].includes(String(body.status||"active").toLowerCase()) ? String(body.status||"active").toLowerCase() : "active";
    if (!name) return jsonResponse({ error: "Class name is required." }, 400, headers);
    if (name.length > 80) return jsonResponse({ error: "Class name is too long." }, 400, headers);
    if (/\b[ABC]\b/i.test(name) || /\s[ABC]$/i.test(name)) return jsonResponse({ error: "Do not create A/B/C class divisions. Use programme class names like Science 1, Science 2, Science 3." }, 400, headers);
    const { data: dup } = await adminClient.from("department_classes").select("id,name,academic_year").eq("department_id", hod.department_id);
    const exists = (dup || []).some((c: any) => String(c.name || "").trim().toLowerCase() === name.toLowerCase() && String(c.academic_year || "").trim() === String(academicYear || "").trim());
    if (exists) return jsonResponse({ error: "This class already exists in your department for the selected academic year." }, 409, headers);
    let { data, error } = await adminClient.from("department_classes").insert({ department_id: hod.department_id, name, academic_year: academicYear, level, stream, capacity, status, is_active: status === "active", created_by: user.id, updated_at: new Date().toISOString() }).select("id,name,academic_year,level,stream,capacity,status,is_active,created_at").single();
    if (error && /column|schema cache|capacity|level|stream|status/i.test(String(error.message||""))) {
      const fb = await adminClient.from("department_classes").insert({ department_id: hod.department_id, name, academic_year: academicYear, is_active: status === "active", created_by: user.id }).select("id,name,academic_year,is_active,created_at").single();
      data = fb.data as any; error = fb.error as any;
    }
    if (error) {
      console.error(error.message);
      if (String(error.code||"") === "23505" || String(error.message||"").toLowerCase().includes("duplicate")) return jsonResponse({ error: "This class already exists in your department." }, 409, headers);
      if (String(error.message||"").includes("department_classes")) return jsonResponse({ error: "Class storage is not installed yet. Apply the latest database migration." }, 500, headers);
      return jsonResponse({ error: "Could not create class." }, 500, headers);
    }
    return jsonResponse({ ok: true, class: data }, 200, headers);
  }

  if (action === "update_class") {
    if (!hod?.department_id) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const classId = String(body.class_id || "").trim();
    const name = String(body.name || "").trim();
    const academicYear = String(body.academic_year || "").trim() || null;
    const level = String(body.level || "").trim() || null;
    const stream = String(body.stream || "").trim() || null;
    const capacityRaw = body.capacity;
    const capacity = (capacityRaw === "" || capacityRaw == null) ? null : Number(capacityRaw);
    if (capacity != null && (!Number.isFinite(capacity) || capacity < 0 || !Number.isInteger(capacity))) return jsonResponse({ error: "Class capacity must be a whole number." }, 400, headers);
    const status = String(body.status || "active").trim().toLowerCase();
    if (!classId || !name) return jsonResponse({ error: "class_id and class name are required." }, 400, headers);
    if (/\b[ABC]\b/i.test(name) || /\s[ABC]$/i.test(name)) return jsonResponse({ error: "Do not create A/B/C class divisions. Use programme class names like Science 1, Science 2, Science 3." }, 400, headers);
    const { data: existing } = await adminClient.from("department_classes").select("id,name").eq("id", classId).eq("department_id", hod.department_id).maybeSingle();
    if (!existing) return jsonResponse({ error: "Class not found in your department." }, 404, headers);
    const { data: dup } = await adminClient.from("department_classes").select("id,name,academic_year").eq("department_id", hod.department_id).neq("id", classId);
    const exists = (dup || []).some((c: any) => String(c.name || "").trim().toLowerCase() === name.toLowerCase() && String(c.academic_year || "").trim() === String(academicYear || "").trim());
    if (exists) return jsonResponse({ error: "Another class with this name/year already exists." }, 409, headers);
    const nextStatus = ["active","inactive","archived"].includes(status) ? status : "active";
    let { data, error } = await adminClient.from("department_classes").update({ name, academic_year: academicYear, level, stream, capacity, status: nextStatus, is_active: nextStatus === "active", updated_at: new Date().toISOString(), updated_by: user.id }).eq("id", classId).eq("department_id", hod.department_id).select("id,name,academic_year,level,stream,capacity,status,is_active,created_at").single();
    if (error && /column|schema cache|status|updated_by|level|stream|capacity/i.test(String(error.message||""))) {
      const fb = await adminClient.from("department_classes").update({ name, academic_year: academicYear, is_active: nextStatus === "active", updated_at: new Date().toISOString() }).eq("id", classId).eq("department_id", hod.department_id).select("id,name,academic_year,is_active,created_at").single();
      data = fb.data as any; error = fb.error as any;
    }
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not update class." }, 500, headers); }
    return jsonResponse({ ok: true, class: data }, 200, headers);
  }

  if (action === "set_class_status") {
    if (!hod?.department_id) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const classId = String(body.class_id || "").trim();
    const status = String(body.status || "").trim().toLowerCase();
    if (!classId || !["active","inactive","archived"].includes(status)) return jsonResponse({ error: "class_id and valid status are required." }, 400, headers);
    const { data: existing } = await adminClient.from("department_classes").select("id,name").eq("id", classId).eq("department_id", hod.department_id).maybeSingle();
    if (!existing) return jsonResponse({ error: "Class not found in your department." }, 404, headers);
    let { error } = await adminClient.from("department_classes").update({ status, is_active: status === "active", updated_at: new Date().toISOString(), updated_by: user.id }).eq("id", classId).eq("department_id", hod.department_id);
    if (error && (String(error.message||"").includes("status") || String(error.message||"").includes("updated_by"))) {
      const fb = await adminClient.from("department_classes").update({ is_active: status === "active", updated_at: new Date().toISOString() }).eq("id", classId).eq("department_id", hod.department_id);
      error = fb.error as any;
    }
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not update class status." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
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
      const deptClasses = await listDeptClasses();
      const classNames = [...new Set([
        ...assignments.map((a: any) => a.class_name).filter(Boolean),
        ...deptClasses.map((c: any) => c.name).filter(Boolean),
      ])];
      const counts: any = { submitted: 0, under_review: 0, rejected: 0, approved: 0, published: 0, draft: 0 };
      if (classNames.length) {
        const { data: profs } = await adminClient.from("student_profiles").select("user_id, form").in("form", classNames).is("deleted_at", null);
        const userIds = (profs || []).map((p: any) => p.user_id);
        if (userIds.length) {
          const { data: grades } = await adminClient.from("student_grades")
            .select("user_id, subject, status, term:academic_terms!inner(name)")
            .in("user_id", userIds);
          for (const g of (grades || []) as any[]) {
            const termName = Array.isArray(g.term) ? g.term[0]?.name : g.term?.name;
            const matches = assignments.some((a: any) => a.subject === g.subject && (!a.term_name || a.term_name === termName));
            if (matches) counts[g.status || "draft"] = (counts[g.status || "draft"] || 0) + 1;
          }
        }
      }
      return jsonResponse({
        department: dept,
        teachers_count: teacherIds.length,
        assignments_count: assignments.length,
        students_count: students.length,
        counts,
        teachers,
        classes: assignments.map((a: any) => ({ class_name: a.class_name, subject: a.subject, term_name: a.term_name || "" })),
        department_classes: deptClasses,
        class_names: classNames,
        students: students.slice(0, 500),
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
    if (to === "rejected") patch.review_comment = comment;
    if (to === "approved") {
      patch.hod_approved_at = now;
      patch.hod_approved_by = user.id;
      patch.review_comment = comment || null;
    }
    if (to === "under_review") patch.review_comment = comment || null;
    const { data: updated, error } = await adminClient.from("student_grades")
      .update(patch).in("term_id", termIds).eq("subject", subject).in("status", from)
      .is("submission_id", null).select("id, user_id, term_id");
    if (error) { console.error(error.message); return { error: "Could not update results.", status: 500 }; }
    for (const row of (updated || [])) {
      try { await adminClient.from("result_workflow_audit").insert({ grade_id: row.id, user_id: row.user_id, term_id: row.term_id, subject, action: to, actor_user_id: user.id, actor_role: "hod", comment: comment || null }); } catch (_e) {}
    }
    return { updated: (updated || []).length };
  }

  async function getAssignedTeacherIds(className: string, subject: string) {
    const { data } = await adminClient.from("teacher_class_assignments")
      .select("teacher_user_id").eq("class_name", className).eq("subject", subject).eq("is_active", true);
    return [...new Set((data || []).map((a: any) => a.teacher_user_id).filter(Boolean))] as string[];
  }

  if (["set_under_review","approve_results","reject_results"].includes(action)) {
    const className = String(body.class_name || "").trim();
    const subject = String(body.subject || "").trim();
    const termName = String(body.term_name || "").trim();
    const comment = String(body.comment || "").trim() || undefined;
    if (!className || !subject || !termName) return jsonResponse({ error: "class_name, subject and term_name are required." }, 400, headers);
    let out: any;
    if (action === "approve_results") out = await transitionResults({ className, subject, termName, from: ["submitted","rejected"], to: "approved", comment });
    else if (action === "reject_results") out = await transitionResults({ className, subject, termName, from: ["submitted","approved"], to: "rejected", requireComment: true, comment });
    else out = await transitionResults({ className, subject, termName, from: ["submitted"], to: "under_review", comment });
    if (out?.error) return jsonResponse({ error: out.error }, out.status || 400, headers);
    if (action === "reject_results" && out.updated > 0) {
      const teacherIds = await getAssignedTeacherIds(className, subject);
      for (const tid of teacherIds) {
        await notify({
          recipient_role: "teacher", recipient_user_id: tid, recipient_department: dept,
          event_type: "result_rejected",
          title: "Results returned for correction",
          body: `Your HOD rejected ${subject} results for ${className} (${termName}). Reason: ${comment}`,
          link_view: "scores", related_entity_type: "student_grades",
        });
      }
    }
    return jsonResponse({ ok: true, ...out }, 200, headers);
  }

  if (action === "submit_results_to_admin") {
    const className = String(body.class_name || "").trim();
    const subject = String(body.subject || "").trim();
    const termName = String(body.term_name || "").trim();
    const academicYear = String(body.academic_year || "").trim() || null;
    if (!className || !subject || !termName) return jsonResponse({ error: "class_name, subject and term_name are required." }, 400, headers);
    const assignments = await getDeptAssignments();
    if (!dept) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    if (!inDeptClass(className, assignments)) return jsonResponse({ error: "You are not allowed to access this class/department." }, 403, headers);
    const out = await listRows(className, subject, termName);
    if (out.error) return jsonResponse({ error: out.error }, out.status, headers);
    const editable = out.rows.filter((r: any) => r.grade_id);
    if (!editable.length) return jsonResponse({ error: "No results found to submit." }, 400, headers);
    const unapproved = editable.filter((r: any) => r.status !== "approved");
    if (unapproved.length) return jsonResponse({ error: `Approve all ${editable.length} student results before submitting them to the administrator (${unapproved.length} still pending HOD approval).` }, 409, headers);
    const { data: dup } = await adminClient.from("result_submissions")
      .select("id").eq("class_name", className).eq("subject", subject).eq("term_name", termName)
      .eq("status", "pending").maybeSingle();
    if (dup) return jsonResponse({ error: "A pending submission already exists for this class, subject and term." }, 409, headers);
    const { data: deptRow } = await adminClient.from("departments").select("id").ilike("name", dept).maybeSingle();
    const { data: submission, error: sErr } = await adminClient.from("result_submissions").insert({
      submitted_by: user.id,
      hod_department: dept,
      department_id: deptRow?.id || null,
      class_name: className,
      subject,
      term_name: termName,
      academic_year: academicYear,
      grade_count: editable.length,
      status: "pending",
    }).select("id").single();
    if (sErr || !submission) { console.error(sErr?.message); return jsonResponse({ error: "Could not create result submission." }, 500, headers); }
    const items = editable.map((r: any) => ({
      submission_id: submission.id,
      grade_id: r.grade_id,
      user_id: r.user_id,
      student_id: r.student_id || null,
      student_name: r.full_name || "Unknown student",
      assessment_score: r.assessment_score ?? null,
      examination_score: r.examination_score ?? null,
      score: r.score ?? null,
      grade_code: null,
    }));
    const { error: itemErr } = await adminClient.from("result_submission_items").insert(items);
    if (itemErr) { console.error(itemErr.message); await adminClient.from("result_submissions").delete().eq("id", submission.id); return jsonResponse({ error: "Could not save submitted scores." }, 500, headers); }
    const gradeIds = editable.map((r: any) => r.grade_id);
    const { error: upErr } = await adminClient.from("student_grades")
      .update({ status: "under_review", submission_id: submission.id, review_comment: null, reviewed_by: null, reviewed_at: null, updated_at: new Date().toISOString() })
      .in("id", gradeIds);
    if (upErr) { console.error(upErr.message); return jsonResponse({ error: "Could not lock submitted results." }, 500, headers); }
    await adminClient.from("result_approval_history").insert({
      submission_id: submission.id, action: "submitted", actor_user_id: user.id, actor_role: "hod",
      comment: `${editable.length} student results submitted for admin approval`,
    });
    for (const r of editable) {
      try { await adminClient.from("result_workflow_audit").insert({ grade_id: r.grade_id, user_id: r.user_id, term_id: r.term_id, subject, action: "under_review", actor_user_id: user.id, actor_role: "hod", comment: "Submitted to administrator" }); } catch (_e) {}
    }
    await notifyAdmins({
      event_type: "result_submission_created",
      title: "New HOD result submission",
      body: `${hod.full_name || dept} submitted ${subject} results for ${className} (${termName}) — ${editable.length} students.`,
      link_view: "hod-submissions", related_entity_type: "result_submissions", related_entity_id: submission.id,
    });
    return jsonResponse({ ok: true, submission_id: submission.id, submitted: editable.length }, 200, headers);
  }

  if (action === "list_notifications" || action === "mark_notification_read" || action === "mark_all_notifications_read") {
    if (action === "mark_all_notifications_read") {
      const { data } = await adminClient.from("notifications").select("id").eq("recipient_role", "hod").or("recipient_user_id.eq." + user.id + ",and(recipient_user_id.is.null,recipient_department.eq." + dept + ")").order("created_at", { ascending: false }).limit(200);
      const ids = (data || []).map((n:any)=>n.id).filter(Boolean);
      if (ids.length) await adminClient.from("notification_reads").upsert(ids.map((id:string)=>({ notification_id:id, user_id:user.id })), { onConflict: "notification_id,user_id" });
      return jsonResponse({ ok: true, marked: ids.length }, 200, headers);
    }
    if (action === "mark_notification_read") {
      const notificationId = String(body.notification_id || "").trim();
      if (!isUuid(notificationId)) return jsonResponse({ error: "A valid notification ID is required." }, 400, headers);
      const { data: note } = await adminClient.from("notifications").select("id, recipient_user_id, recipient_department").eq("id", notificationId).maybeSingle();
      if (!note || (note.recipient_user_id && note.recipient_user_id !== user.id) || (!note.recipient_user_id && note.recipient_department && note.recipient_department !== dept)) {
        return jsonResponse({ error: "Notification not found." }, 404, headers);
      }
      await adminClient.from("notification_reads").upsert({ notification_id: notificationId, user_id: user.id }, { onConflict: "notification_id,user_id" });
      return jsonResponse({ ok: true }, 200, headers);
    }
    const { data } = await adminClient.from("notifications")
      .select("id, event_type, title, body, link_view, related_entity_type, related_entity_id, created_at")
      .eq("recipient_role", "hod")
      .or(`recipient_user_id.eq.${user.id},and(recipient_user_id.is.null,recipient_department.eq.${dept})`)
      .order("created_at", { ascending: false }).limit(100);
    const { data: reads } = await adminClient.from("notification_reads").select("notification_id").eq("user_id", user.id);
    const readSet = new Set((reads || []).map((r: any) => r.notification_id));
    return jsonResponse({ notifications: (data || []).map((n: any) => ({ ...n, is_read: readSet.has(n.id) })) }, 200, headers);
  }


  if (action === "change_password") {
    const newPassword = String(body.new_password || "");
    if (newPassword.length < 8) return jsonResponse({ error: "Password must be at least 8 characters." }, 400, headers);
    const { error } = await adminClient.auth.admin.updateUserById(user.id, { password: newPassword });
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not change password." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (action === "get_academic_options") {
    const { data: deptRows, error: dErr } = await adminClient
      .from("departments").select("id, name, code, is_active")
      .eq("is_active", true).order("name", { ascending: true });
    if (dErr) { console.error(dErr.message); return jsonResponse({ error: "Could not load departments." }, 500, headers); }
    const { data: subjectRows } = await adminClient
      .from("department_subjects").select("department_id, subject_name, subject_code, subject_type, is_active")
      .eq("is_active", true).order("subject_name", { ascending: true });
    const { data: studentRows } = await adminClient
      .from("student_profiles").select("form, programme, department").is("deleted_at", null).limit(1000);
    const { data: assignmentRows } = await adminClient
      .from("teacher_class_assignments").select("class_name, programme, term_name, academic_year").is("is_active", true).limit(1000);

    const departments = (deptRows || []).map((d: any) => ({
      id: d.id,
      name: d.name,
      code: d.code || "",
      subjects: (subjectRows || [])
        .filter((s: any) => s.department_id === d.id)
        .map((s: any) => ({ name: s.subject_name, code: s.subject_code || "", type: s.subject_type || "core" })),
    }));
    const collect = (...values: any[]) => [...new Set(values.map((v) => String(v || "").trim()).filter(Boolean))].sort();
    const classes = collect(...(studentRows || []).map((r: any) => r.form), ...(assignmentRows || []).map((r: any) => r.class_name));
    const terms = collect(...(assignmentRows || []).map((r: any) => r.term_name));
    const academicYears = collect(...(assignmentRows || []).map((r: any) => r.academic_year));
    const programmes = collect(dept, ...(studentRows || []).map((r: any) => r.programme), ...(assignmentRows || []).map((r: any) => r.programme));
    return jsonResponse({ departments, classes, terms, academic_years: academicYears, programmes }, 200, headers);
  }

  if (action === "submit_teacher_request") {
    const fullName = String(body.full_name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const staffId = String(body.staff_id || "").trim() || null;
    const phone = String(body.phone || "").trim() || null;
    const department = String(body.department || hod.department || "").trim() || null;
    const programme = String(body.programme || department || "").trim() || null;
    const className = String(body.class_name || "").trim() || null;
    const subject = String(body.subject || "").trim() || null;
    const termName = String(body.term_name || "").trim() || null;
    const academicYear = String(body.academic_year || "").trim() || null;
    const notes = String(body.notes || "").trim() || null;
    if (!fullName) return jsonResponse({ error: "Teacher full name is required." }, 400, headers);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ error: "A valid teacher email is required." }, 400, headers);
    if (!dept) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    if (department && department.toLowerCase() !== dept.toLowerCase()) {
      return jsonResponse({ error: "You can only submit teacher requests for your assigned department." }, 403, headers);
    }
    if (!department && !dept) return jsonResponse({ error: "Select the course/department for this teacher." }, 400, headers);
    if (className && !(await activeClassNameAllowed(className))) return jsonResponse({ error: "Select an active class from your department classes." }, 400, headers);
    if (className && !subject) return jsonResponse({ error: "Select a subject for the class assignment." }, 400, headers);

    // Prevent obvious duplicates
    const { data: existingTeacher } = await adminClient.from("teachers").select("user_id").ilike("email", email).maybeSingle();
    if (existingTeacher) return jsonResponse({ error: "A teacher account with this email already exists." }, 409, headers);
    const { data: existingPending } = await adminClient.from("teacher_account_requests").select("id,status").ilike("email", email).eq("status", "pending").maybeSingle();
    if (existingPending) return jsonResponse({ error: "A pending request already exists for this email." }, 409, headers);
    if (staffId) {
      const { data: dupStaff } = await adminClient.from("teachers").select("user_id").eq("staff_id", staffId).maybeSingle();
      if (dupStaff) return jsonResponse({ error: "This staff ID is already used by a teacher." }, 409, headers);
      const { data: dupHod } = await adminClient.from("hods").select("user_id").eq("staff_id", staffId).maybeSingle();
      if (dupHod) return jsonResponse({ error: "This staff ID is already used by an HOD." }, 409, headers);
    }

    const payload: Record<string, unknown> = {
      requested_by: user.id,
      hod_department: hod.department || null,
      full_name: fullName,
      staff_id: staffId,
      email,
      phone,
      department: department || dept || null,
      notes,
      status: "pending",
      updated_at: new Date().toISOString(),
    };
    const extended: Record<string, unknown> = { ...payload, programme, class_name: className, subject, term_name: termName, academic_year: academicYear };
    let { error } = await adminClient.from("teacher_account_requests").insert(extended);
    if (error && /column|schema cache/i.test(error.message)) {
      ({ error } = await adminClient.from("teacher_account_requests").insert(payload));
    }
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not submit teacher request. " + error.message }, 500, headers); }
    await notifyAdmins({
      event_type: "teacher_request_created",
      title: "New teacher registration request",
      body: `${hod.full_name || dept} (${dept}) submitted a teacher registration request for ${fullName} (${email}).`,
      link_view: "teacher-approvals", related_entity_type: "teacher_account_requests",
    });
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (action === "resubmit_teacher_request") {
    const requestId = String(body.request_id || "").trim();
    if (!isUuid(requestId)) return jsonResponse({ error: "A valid request ID is required." }, 400, headers);
    const { data: req } = await adminClient.from("teacher_account_requests").select("*").eq("id", requestId).maybeSingle();
    if (!req || req.requested_by !== user.id) return jsonResponse({ error: "Request not found." }, 404, headers);
    if (req.status !== "rejected") return jsonResponse({ error: "Only rejected requests can be resubmitted." }, 409, headers);
    if (!dept) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const fullName = String(body.full_name || req.full_name || "").trim();
    const email = String(body.email || req.email || "").trim().toLowerCase();
    const department = String(body.department || req.department || dept).trim();
    if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ error: "A valid teacher name and email are required." }, 400, headers);
    if (department.toLowerCase() !== dept.toLowerCase()) return jsonResponse({ error: "You can only submit teacher requests for your assigned department." }, 403, headers);
    const { data: dupPending } = await adminClient.from("teacher_account_requests").select("id").ilike("email", email).eq("status", "pending").neq("id", requestId).maybeSingle();
    if (dupPending) return jsonResponse({ error: "A pending request already exists for this email." }, 409, headers);
    const patch: Record<string, unknown> = {
      full_name: fullName, email,
      staff_id: body.staff_id !== undefined ? (String(body.staff_id || "").trim() || null) : req.staff_id,
      phone: body.phone !== undefined ? (String(body.phone || "").trim() || null) : req.phone,
      department,
      programme: body.programme !== undefined ? (String(body.programme || "").trim() || department) : (req.programme || department),
      class_name: body.class_name !== undefined ? (String(body.class_name || "").trim() || null) : req.class_name,
      subject: body.subject !== undefined ? (String(body.subject || "").trim() || null) : req.subject,
      term_name: body.term_name !== undefined ? (String(body.term_name || "").trim() || null) : req.term_name,
      academic_year: body.academic_year !== undefined ? (String(body.academic_year || "").trim() || null) : req.academic_year,
      notes: body.notes !== undefined ? (String(body.notes || "").trim() || null) : req.notes,
      status: "pending", admin_note: null, reviewed_by: null, reviewed_at: null,
      revision: Number(req.revision || 1) + 1, updated_at: new Date().toISOString(),
    };
    const { error } = await adminClient.from("teacher_account_requests").update(patch).eq("id", requestId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not resubmit teacher request." }, 500, headers); }
    await notifyAdmins({
      event_type: "teacher_request_created",
      title: "Corrected teacher registration request",
      body: `${hod.full_name || dept} (${dept}) resubmitted the teacher registration request for ${fullName} (${email}).`,
      link_view: "teacher-approvals", related_entity_type: "teacher_account_requests", related_entity_id: requestId,
    });
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (action === "list_teacher_requests") {
    let { data, error } = await adminClient
      .from("teacher_account_requests")
      .select("id, full_name, staff_id, email, phone, department, programme, class_name, subject, term_name, academic_year, notes, status, admin_note, revision, created_at, reviewed_at")
      .eq("requested_by", user.id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error && /column|schema cache/i.test(error.message)) {
      const fb = await adminClient
        .from("teacher_account_requests")
        .select("id, full_name, staff_id, email, phone, department, notes, status, admin_note, created_at, reviewed_at")
        .eq("requested_by", user.id)
        .order("created_at", { ascending: false })
        .limit(100);
      data = fb.data as any; error = fb.error as any;
    }
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not load teacher requests." }, 500, headers); }
    return jsonResponse({ requests: data || [] }, 200, headers);
  }

  if (action === "resubmit_student_request") {
    const requestId = String(body.request_id || "").trim();
    if (!isUuid(requestId)) return jsonResponse({ error: "A valid request ID is required." }, 400, headers);
    const { data: reqRow } = await adminClient.from("student_account_requests").select("*").eq("id", requestId).eq("requested_by", user.id).maybeSingle();
    if (!reqRow) return jsonResponse({ error: "Request not found." }, 404, headers);
    if (reqRow.status !== "rejected") return jsonResponse({ error: "Only rejected requests can be corrected and resubmitted." }, 409, headers);
    const className = body.class_name !== undefined ? (String(body.class_name || "").trim() || null) : reqRow.class_name;
    if (className && !(await activeClassNameAllowed(className))) return jsonResponse({ error: "Select an active class from your department classes." }, 400, headers);
    const patch: any = { status: "pending", admin_note: null, reviewed_by: null, reviewed_at: null, updated_at: new Date().toISOString(), revision: Number(reqRow.revision || 1) + 1 };
    if (body.full_name !== undefined) patch.full_name = String(body.full_name || "").trim() || reqRow.full_name;
    if (body.date_of_birth !== undefined) patch.date_of_birth = String(body.date_of_birth || "").trim() || null;
    if (body.gender !== undefined) patch.gender = String(body.gender || "").trim() || null;
    if (body.phone !== undefined) patch.phone = String(body.phone || "").trim() || null;
    if (body.contact_email !== undefined) patch.contact_email = String(body.contact_email || "").trim().toLowerCase() || null;
    if (body.hometown !== undefined) patch.hometown = String(body.hometown || "").trim() || null;
    if (body.guardian_name !== undefined) patch.guardian_name = String(body.guardian_name || "").trim() || null;
    if (body.guardian_phone !== undefined) patch.guardian_phone = String(body.guardian_phone || "").trim() || null;
    if (body.guardian_email !== undefined) patch.guardian_email = String(body.guardian_email || "").trim().toLowerCase() || null;
    if (body.department !== undefined) patch.department = String(body.department || "").trim() || null;
    if (body.programme !== undefined) patch.programme = String(body.programme || "").trim() || null;
    if (body.class_name !== undefined) patch.class_name = className;
    if (body.house !== undefined) patch.house = String(body.house || "").trim() || null;
    if (body.notes !== undefined) patch.notes = String(body.notes || "").trim() || null;
    const { error } = await adminClient.from("student_account_requests").update(patch).eq("id", requestId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not resubmit student request." }, 500, headers); }
    await notifyAdmins({ event_type: "student_request_resubmitted", title: "Student request resubmitted", body: (patch.full_name || reqRow.full_name) + " was corrected and resubmitted by " + (hod.full_name || dept) + ".", link_view: "student-requests", related_entity_type: "student_account_requests", related_entity_id: requestId });
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (action === "submit_student_request") {
    const fullName = String(body.full_name || "").trim();
    const dateOfBirth = String(body.date_of_birth || "").trim() || null;
    const gender = String(body.gender || "").trim() || null;
    const phone = String(body.phone || "").trim() || null;
    const contactEmail = String(body.contact_email || "").trim().toLowerCase() || null;
    const hometown = String(body.hometown || "").trim() || null;
    const guardianName = String(body.guardian_name || "").trim() || null;
    const guardianPhone = String(body.guardian_phone || "").trim() || null;
    const guardianEmail = String(body.guardian_email || "").trim().toLowerCase() || null;
    const department = String(body.department || hod.department || "").trim() || null;
    const programme = String(body.programme || department || "").trim() || null;
    const className = String(body.class_name || "").trim() || null;
    const houseVal = String(body.house || "").trim() || null;
    const notes = String(body.notes || "").trim() || null;
    if (fullName.length < 2) return jsonResponse({ error: "Student full name is required." }, 400, headers);
    if (!department && !dept) return jsonResponse({ error: "Select the course/department for this student." }, 400, headers);
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) return jsonResponse({ error: "Enter a valid contact email." }, 400, headers);
    if (guardianEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardianEmail)) return jsonResponse({ error: "Enter a valid guardian email." }, 400, headers);
    if (className && !(await activeClassNameAllowed(className))) return jsonResponse({ error: "Select an active class from your department classes." }, 400, headers);
    if (houseVal && !["Axorlu", "Gbordzor", "Wenya", "Tamakloe"].includes(houseVal)) return jsonResponse({ error: "Select a valid house." }, 400, headers);

    let dupQuery = adminClient.from("student_account_requests").select("id").ilike("full_name", fullName).eq("status", "pending");
    if (department || dept) dupQuery = dupQuery.ilike("department", department || dept || "");
    const { data: existingPending } = await dupQuery.maybeSingle();
    if (existingPending) return jsonResponse({ error: "A pending student request with this name and course already exists." }, 409, headers);

    const { error } = await adminClient.from("student_account_requests").insert({
      requested_by: user.id,
      hod_department: hod.department || null,
      full_name: fullName,
      date_of_birth: dateOfBirth,
      gender,
      phone,
      contact_email: contactEmail,
      hometown,
      guardian_name: guardianName,
      guardian_phone: guardianPhone,
      guardian_email: guardianEmail,
      department: department || dept || null,
      programme: programme || department || dept || null,
      class_name: className,
      house: houseVal,
      notes,
      status: "pending",
      updated_at: new Date().toISOString(),
    });
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not submit student request. " + error.message }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (action === "list_student_requests") {
    const { data, error } = await adminClient
      .from("student_account_requests")
      .select("id, full_name, date_of_birth, gender, phone, contact_email, hometown, guardian_name, guardian_phone, guardian_email, department, programme, class_name, house, notes, status, admin_note, created_at, reviewed_at, approved_student_id")
      .eq("requested_by", user.id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not load student requests." }, 500, headers); }
    return jsonResponse({ requests: data || [] }, 200, headers);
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
