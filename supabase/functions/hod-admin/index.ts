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

// Stores a recoverable, encrypted copy of the one-time student password for the
// Admin Student access notice. Uses the same key derivation as admissions-admin.
async function saveStudentAccessCredential(userId: string, studentId: string, password: string, issuedBy: string) {
  try {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`ati-student-access:${serviceRoleKey || ""}:${userId}`),
    );
    const key = await crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = new Uint8Array(await crypto.subtle.encrypt(
      { name: "AES-GCM", iv }, key, new TextEncoder().encode(password),
    ));
    const combined = new Uint8Array(iv.length + cipher.length);
    combined.set(iv, 0);
    combined.set(cipher, iv.length);
    let binary = "";
    for (const byte of combined) binary += String.fromCharCode(byte);
    const encryptedPassword = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    const now = new Date().toISOString();
    await adminClient!.from("student_access_credentials").upsert({
      user_id: userId,
      student_id: studentId,
      login_email: `${studentId.toLowerCase()}@students.anlo.invalid`,
      encrypted_password: encryptedPassword,
      issued_by: issuedBy,
      issued_at: now,
      updated_at: now,
    }, { onConflict: "user_id" });
  } catch (err) {
    console.error("saveStudentAccessCredential", (err as Error)?.message);
  }
}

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
    .from("hods").select("user_id, full_name, email, phone, department, department_id, is_active, staff_id, avatar_url, created_at, updated_at, deleted_at").eq("user_id", user.id).maybeSingle();
  if (hErr) { console.error(hErr.message); return jsonResponse({ error: "Could not verify HOD account." }, 500, headers); }
  if (!hod || !hod.is_active || hod.deleted_at) return jsonResponse({ error: "This account is not an active HOD account." }, 403, headers);
  const dept = String(hod.department || "").trim();

  // Resolve the HOD's department ID from the link column, falling back to the department name
  // for HOD accounts created before department_id was stored.
  let hodDeptId: string | null = (hod as any).department_id || null;
  if (!hodDeptId && dept) {
    const { data: deptRow } = await adminClient.from("departments").select("id").ilike("name", dept).maybeSingle();
    if (deptRow?.id) {
      hodDeptId = deptRow.id;
      (hod as any).department_id = hodDeptId;
      await adminClient.from("hods").update({ department_id: hodDeptId }).eq("user_id", user.id);
    }
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return jsonResponse({ error: "Invalid JSON body." }, 400, headers);
    body = parsed as Record<string, unknown>;
  } catch { return jsonResponse({ error: "Invalid JSON." }, 400, headers); }

  const action = String(body.action || "");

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

  // Provision a minimal parent login from the guardian email on an HOD-created/updated student.
  // Credentials are returned once; only their hashed password is stored in Supabase Auth.
  async function issueParentAccess(input: {
    studentUserId: string;
    studentId: string;
    studentName: string;
    guardianName?: string | null;
    guardianEmail?: string | null;
    guardianPhone?: string | null;
  }) {
    const email = String(input.guardianEmail || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { issued: false, reason: "No valid guardian email was provided, so parent access was not issued." };
    }
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    const password = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => alphabet[b % alphabet.length]).join("");
    const parentName = String(input.guardianName || "").trim() || "Parent / Guardian";
    const phone = String(input.guardianPhone || "").trim() || null;

    const { data: existingParent } = await adminClient.from("parents")
      .select("user_id, full_name, phone").ilike("email", email).maybeSingle();
    let parentUserId = "";
    let createdAccount = false;

    if (existingParent?.user_id) {
      parentUserId = existingParent.user_id;
      const { error: upErr } = await adminClient.auth.admin.updateUserById(parentUserId, {
        password,
        user_metadata: {
          full_name: existingParent.full_name || parentName,
          role: "parent",
          phone: phone || existingParent.phone || "",
          must_change_password: true,
        },
      });
      if (upErr) {
        console.error("issueParentAccess update", upErr.message);
        return { issued: false, reason: "Parent account exists but its password could not be updated." };
      }
    } else {
      const { data: created, error: cErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: parentName, role: "parent", phone: phone || "", must_change_password: true },
      });
      if (cErr || !created?.user) {
        console.error("issueParentAccess create", cErr?.message);
        return { issued: false, reason: "Parent login could not be created. Contact the administrator." };
      }
      parentUserId = created.user.id;
      createdAccount = true;
    }

    const { error: pErr } = await adminClient.from("parents").upsert({
      user_id: parentUserId,
      full_name: existingParent?.full_name || parentName,
      email,
      phone: phone || existingParent?.phone || null,
      is_active: true,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (pErr) {
      console.error("issueParentAccess profile", pErr.message);
      return { issued: false, reason: "Could not save the parent record." };
    }
    const { error: lErr } = await adminClient.from("parent_student_links").upsert({
      parent_user_id: parentUserId,
      student_user_id: input.studentUserId,
      relationship: "Parent / Guardian",
      is_active: true,
      updated_at: new Date().toISOString(),
    }, { onConflict: "parent_user_id,student_user_id" });
    if (lErr) {
      console.error("issueParentAccess link", lErr.message);
      return { issued: false, reason: "Could not link the parent to this student." };
    }
    await notifyAdmins({
      event_type: "parent_credentials_issued",
      title: "Parent access issued",
      body: `Parent login for ${input.studentName} (${input.studentId}) was issued to ${email}.`,
      link_view: "students", related_entity_type: "student_profiles", related_entity_id: input.studentUserId,
    });
    return {
      issued: true,
      parent_user_id: parentUserId,
      full_name: existingParent?.full_name || parentName,
      email,
      phone: phone || existingParent?.phone || "",
      password,
      is_new_parent: createdAccount,
      login_url: "https://theodoreweto.github.io/student-portal/parent/",
    };
  }

  // Ensure each student has an academic_semesters row for the selected semester so scores and
  // HOD result review work even when semesters were not pre-created in the database.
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
      const { data: inserted, error } = await adminClient.from("academic_semesters")
        .upsert(missing.map((uid) => ({ user_id: uid, name: semesterName, week: 1, total_weeks: 1, is_current: !hasCurrent.has(uid) })),
          { onConflict: "user_id,name", ignoreDuplicates: true })
        .select("id, user_id");
      if (error) console.error("ensureSemestersForStudents", error.message);
      for (const row of (inserted || []) as any[]) map[row.user_id] = row.id;
      if (Object.keys(map).length !== ids.length) {
        const { data: refetched } = await adminClient.from("academic_semesters")
          .select("id, user_id").in("user_id", ids).eq("name", semesterName);
        for (const row of (refetched || []) as any[]) map[row.user_id] = row.id;
      }
    }
    return map;
  }

  async function allocateStudentId(admissionYear: number) {
    for (let attempt = 0; attempt < 9999; attempt++) {
      const { data: row } = await adminClient.from("admission_id_counters")
        .select("last_sequence").eq("admission_year", admissionYear).maybeSingle();
      const current = Number(row?.last_sequence || 0);
      const { data: updated } = row
        ? await adminClient.from("admission_id_counters")
          .update({ last_sequence: current + 1, updated_at: new Date().toISOString() })
          .eq("admission_year", admissionYear).eq("last_sequence", current)
          .select("last_sequence").maybeSingle()
        : await adminClient.from("admission_id_counters")
          .insert({ admission_year: admissionYear, last_sequence: 1, updated_at: new Date().toISOString() })
          .select("last_sequence").maybeSingle();
      if (!updated) continue;
      const candidate = `ATI-${admissionYear}-${String(Number(updated.last_sequence)).padStart(4, "0")}`;
      const [{ data: pDup }, { data: aDup }] = await Promise.all([
        adminClient.from("student_profiles").select("user_id").eq("student_id", candidate).maybeSingle(),
        adminClient.from("admission_applications").select("id").eq("student_id", candidate).maybeSingle(),
      ]);
      if (!pDup && !aDup) return candidate;
    }
    return null;
  }

  async function getApprovedTeacherMap(ids: string[]) {
    const map: Record<string, any> = {};
    if (!ids.length) return map;
    const { data } = await adminClient
      .from("teachers")
      .select("user_id, full_name, email, phone, department, department_id, is_active, approval_status, status")
      .in("user_id", ids);
    for (const t of (data || []) as any[]) {
      const approval = String(t.approval_status || t.status || "approved").toLowerCase();
      if (t.is_active !== false && (approval === "approved" || approval === "active" || !approval)) map[t.user_id] = t;
    }
    return map;
  }

  async function getDeptAssignments() {
    let q = adminClient.from("teacher_class_assignments").select("id, teacher_user_id, class_name, subject, semester_name, department, academic_year, is_active");
    if (dept) q = q.eq("department", dept);
    let { data, error } = await q.order("class_name", { ascending: true });
    if (error) {
      // backward compatibility before hardening migration
      let q2 = adminClient.from("teacher_class_assignments").select("id, teacher_user_id, class_name, subject, semester_name, department");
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
        let { data: a2, error: a2Err } = await adminClient.from("teacher_class_assignments").select("id, teacher_user_id, class_name, subject, semester_name, department, academic_year, is_active").in("teacher_user_id", ids);
        if (a2Err) {
          const fb2 = await adminClient.from("teacher_class_assignments").select("id, teacher_user_id, class_name, subject, semester_name, department").in("teacher_user_id", ids);
          a2 = fb2.data as any;
        }
        rows = (a2 || []).filter((a: any) => a.is_active !== false);
      }
    }
    // Only approved, active teachers may be surfaced to HODs.
    const approvedMap = await getApprovedTeacherMap([...new Set(rows.map((a: any) => a.teacher_user_id).filter(Boolean))] as string[]);
    return rows.filter((a: any) => !!approvedMap[a.teacher_user_id]);
  }

  async function getDeptTeacherIds(assignments: any[]) {
    const ids = new Set<string>();
    for (const a of assignments) if (a.teacher_user_id) ids.add(a.teacher_user_id);
    const approvedMap = await getApprovedTeacherMap([...ids]);
    return Object.keys(approvedMap);
  }

  const STUDENT_PROFILE_FIELDS = "user_id, full_name, student_id, form, department, department_id, programme, current_level, house, gender, date_of_birth, hometown, student_phone, contact_email, guardian_name, guardian_phone, guardian_email, deleted_at";

  async function getDeptStudents(assignments: any[]) {
    const classNames = [...new Set(assignments.map((a: any) => a.class_name).filter(Boolean))];
    const safeDept = String(dept || "").replace(/[\\%_"]/g, "\\$&");
    let q = adminClient.from("student_profiles").select(STUDENT_PROFILE_FIELDS)
      .is("deleted_at", null).order("full_name", { ascending: true });
    if (hodDeptId) q = q.or(`department_id.eq.${hodDeptId},department.ilike."${safeDept}",form.in.(${classNames.length ? classNames.map((c: string) => `"${c.replace(/"/g, '\\"')}"`).join(",") : '"__none__"'})`);
    else if (dept) q = q.ilike("department", safeDept);
    let { data: students, error } = await q;
    if (error) { console.error("getDeptStudents", error.message); students = []; }
    let rows = students || [];
    if (!rows.length && classNames.length) {
      const { data } = await adminClient.from("student_profiles")
        .select(STUDENT_PROFILE_FIELDS)
        .in("form", classNames).is("deleted_at", null).order("full_name", { ascending: true });
      rows = data || [];
    }
    if (!hodDeptId && !dept && !classNames.length) return [];
    // Never leak students outside this HOD's department.
    rows = rows.filter((p: any) =>
      (hodDeptId && p.department_id === hodDeptId) ||
      (dept && String(p.department || "").trim().toLowerCase() === dept.toLowerCase()) ||
      (p.form && classNames.includes(p.form))
    );
    return rows.map((p: any) => ({ ...p, class_name: p.form }));
  }

  async function listDeptClasses(includeInactive = false) {
    const deptId = hodDeptId as string | undefined;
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
    if (!hodDeptId) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const classes = await listDeptClasses(true);
    const enriched = [];
    for (const c of classes) enriched.push({ ...c, usage: await classUsage(c.name) });
    return jsonResponse({ classes: enriched }, 200, headers);
  }

  if (action === "create_class") {
    if (!hodDeptId) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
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
    if (!hodDeptId) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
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
    if (!hodDeptId) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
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
      const teacherMap = await getApprovedTeacherMap(teacherIds);
      const teachers = assignments.map((a: any) => {
        const t = teacherMap[a.teacher_user_id] || {};
        return { assignment_id: a.id, teacher_user_id: a.teacher_user_id, full_name: t.full_name || "Unknown teacher", email: t.email || "", class_name: a.class_name, subject: a.subject, semester_name: a.semester_name || "" };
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
            .select("user_id, subject, status, semester:academic_semesters!inner(name)")
            .in("user_id", userIds);
          for (const g of (grades || []) as any[]) {
            const semesterName = Array.isArray(g.semester) ? g.semester[0]?.name : g.semester?.name;
            const matches = assignments.some((a: any) => a.subject === g.subject && (!a.semester_name || a.semester_name === semesterName));
            if (matches) counts[g.status || "draft"] = (counts[g.status || "draft"] || 0) + 1;
          }
        }
      }
      return jsonResponse({
        department: dept,
        hod: { ...hod, email: hod.email || user.email || "", department_id: hodDeptId },
        teachers_count: teacherIds.length,
        assignments_count: assignments.length,
        students_count: students.length,
        counts,
        teachers,
        classes: assignments.map((a: any) => ({ class_name: a.class_name, subject: a.subject, semester_name: a.semester_name || "" })),
        department_classes: deptClasses,
        class_names: classNames,
        students: students.slice(0, 500),
      }, 200, headers);
    } catch (e) {
      console.error((e as Error).message);
      return jsonResponse({ error: "Could not load dashboard." }, 500, headers);
    }
  }

  async function listRows(className: string, subject: string, semesterName: string) {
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
    await ensureSemestersForStudents(semesterName, userIds);
    let semesters: any[] = [];
    if (userIds.length) {
      const { data: tRows } = await adminClient.from("academic_semesters").select("id, user_id, name").in("user_id", userIds).eq("name", semesterName);
      semesters = tRows || [];
    }
    const semesterByUser: Record<string, string> = {};
    for (const t of semesters) semesterByUser[t.user_id] = t.id;
    const semesterIds = semesters.map((t: any) => t.id);
    let grades: any[] = [];
    if (semesterIds.length) {
      const { data: gRows } = await adminClient.from("student_grades")
        .select("id, user_id, semester_id, subject, assessment_score, examination_score, score, is_published, status, review_comment")
        .in("semester_id", semesterIds).eq("subject", subject);
      grades = gRows || [];
    }
    const gradeByUser: Record<string, any> = {};
    for (const g of grades) gradeByUser[g.user_id] = g;
    const rows = students.map((s: any) => {
      const g = gradeByUser[s.user_id] || {};
      return {
        user_id: s.user_id, full_name: s.full_name, student_id: s.student_id,
        semester_id: semesterByUser[s.user_id] || null, grade_id: g.id || null,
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
    const semesterName = String(body.semester_name || "").trim();
    if (!className || !subject || !semesterName) return jsonResponse({ error: "class_name, subject and semester_name are required." }, 400, headers);
    const out = await listRows(className, subject, semesterName);
    if (out.error) return jsonResponse({ error: out.error }, out.status, headers);
    return jsonResponse({ rows: out.rows }, 200, headers);
  }

  async function transitionResults(opts: { className: string; subject: string; semesterName: string; from: string[]; to: string; requireComment?: boolean; comment?: string }) {
    const { className, subject, semesterName, from, to, requireComment, comment } = opts;
    const assignments = await getDeptAssignments();
    if (!dept) return { error: "Your HOD account has no department assigned.", status: 403 };
    if (!inDeptClass(className, assignments)) return { error: "You are not allowed to access this class/department.", status: 403 };
    if (requireComment && !comment) return { error: "A reason/comment is required when rejecting results.", status: 400 };
    const { data: profs } = await adminClient.from("student_profiles").select("user_id, department").eq("form", className).is("deleted_at", null);
    const students = (profs || []).filter((p: any) => !p.department || p.department === dept);
    const userIds = students.map((p: any) => p.user_id);
    if (!userIds.length) return { updated: 0 };
    await ensureSemestersForStudents(semesterName, userIds);
    const { data: tRows } = await adminClient.from("academic_semesters").select("id,user_id").in("user_id", userIds).eq("name", semesterName);
    const semesterIds = (tRows || []).map((t: any) => t.id);
    if (!semesterIds.length) return { updated: 0 };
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
      .update(patch).in("semester_id", semesterIds).eq("subject", subject).in("status", from)
      .is("submission_id", null).select("id, user_id, semester_id");
    if (error) { console.error(error.message); return { error: "Could not update results.", status: 500 }; }
    for (const row of (updated || [])) {
      try { await adminClient.from("result_workflow_audit").insert({ grade_id: row.id, user_id: row.user_id, semester_id: row.semester_id, subject, action: to, actor_user_id: user.id, actor_role: "hod", comment: comment || null }); } catch (_e) {}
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
    const semesterName = String(body.semester_name || "").trim();
    const comment = String(body.comment || "").trim() || undefined;
    if (!className || !subject || !semesterName) return jsonResponse({ error: "class_name, subject and semester_name are required." }, 400, headers);
    let out: any;
    if (action === "approve_results") out = await transitionResults({ className, subject, semesterName, from: ["submitted","rejected"], to: "approved", comment });
    else if (action === "reject_results") out = await transitionResults({ className, subject, semesterName, from: ["submitted","approved"], to: "rejected", requireComment: true, comment });
    else out = await transitionResults({ className, subject, semesterName, from: ["submitted"], to: "under_review", comment });
    if (out?.error) return jsonResponse({ error: out.error }, out.status || 400, headers);
    if (action === "reject_results" && out.updated > 0) {
      const teacherIds = await getAssignedTeacherIds(className, subject);
      for (const tid of teacherIds) {
        await notify({
          recipient_role: "teacher", recipient_user_id: tid, recipient_department: dept,
          event_type: "result_rejected",
          title: "Results returned for correction",
          body: `Your HOD rejected ${subject} results for ${className} (${semesterName}). Reason: ${comment}`,
          link_view: "scores", related_entity_type: "student_grades",
        });
      }
    }
    return jsonResponse({ ok: true, ...out }, 200, headers);
  }

  if (action === "list_result_batches") {
    const { data, error } = await adminClient.from("result_upload_batches").select("id,teacher_user_id,department,class_name,subject,semester_name,academic_year,file_name,status,row_count,valid_row_count,error_count,summary_json,hod_comment,admin_comment,created_at,updated_at,submitted_to_hod_at").eq("department", dept).in("status", ["Submitted to HOD","Returned by HOD","HOD Approved","Returned by Administrator","Admin Approved","Published","Draft"]).order("created_at",{ascending:false}).limit(100);
    if (error) return jsonResponse({ error: "Could not load result batches." }, 500, headers);
    return jsonResponse({ batches: data || [] }, 200, headers);
  }

  if (action === "review_result_batch") {
    const batchId = String(body.batch_id || "").trim();
    const decision = String(body.decision || "").trim(); // approve | return
    const comment = String(body.comment || "").trim() || null;
    if (!isUuid(batchId) || !["approve","return"].includes(decision)) return jsonResponse({ error: "batch_id and a valid decision are required." }, 400, headers);
    if (decision === "return" && !comment) return jsonResponse({ error: "A reason/comment is required when returning a batch." }, 400, headers);
    const { data: batch } = await adminClient.from("result_upload_batches").select("*").eq("id", batchId).eq("department", dept).maybeSingle();
    if (!batch) return jsonResponse({ error: "Batch not found." }, 404, headers);
    if (!inDeptClass(batch.class_name, await getDeptAssignments())) return jsonResponse({ error: "You are not allowed to access this class/department." }, 403, headers);
    if (!["Submitted to HOD","Returned by Administrator","Draft"].includes(String(batch.status))) return jsonResponse({ error: `This batch is ${batch.status} and cannot be reviewed now.` }, 409, headers);
    const now = new Date().toISOString();
    if (decision === "approve") {
      const { data: profs } = await adminClient.from("student_profiles").select("user_id").eq("form", batch.class_name).is("deleted_at", null);
      const ids = (profs||[]).map((p:any)=>p.user_id); await ensureSemestersForStudents(batch.semester_name, ids);
      const { data: tRows } = ids.length ? await adminClient.from("academic_semesters").select("id").in("user_id", ids).eq("name", batch.semester_name) : { data: [] as any[] };
      const semesterIds = (tRows||[]).map((t:any)=>t.id);
      if (semesterIds.length) {
        const { data: affected } = await adminClient.from("student_grades").select("id").in("semester_id", semesterIds).eq("subject", batch.subject).eq("upload_batch_id", batchId).in("status", ["submitted","draft","rejected","under_review"]);
        await adminClient.from("student_grades").update({ status: "approved", hod_approved_at: now, hod_approved_by: user.id, reviewed_at: now, reviewed_by: user.id, review_comment: comment, updated_at: now }).in("semester_id", semesterIds).eq("subject", batch.subject).eq("upload_batch_id", batchId).in("status", ["submitted","draft","rejected","under_review"]);
        // best-effort audit
        try { await adminClient.from("result_audit_logs").insert({ actor_user_id: user.id, actor_role: "hod", action: "hod_approved_batch", entity_type: "result_upload_batch", entity_id: batchId, details: { affected: (affected||[]).length, subject: batch.subject, class_name: batch.class_name, semester_name: batch.semester_name } }); } catch {}
      }
      await adminClient.from("result_upload_batches").update({ status: "HOD Approved", hod_reviewed_at: now, hod_reviewed_by: user.id, hod_comment: comment, updated_at: now }).eq("id", batchId);
      // keep result_submissions in sync for admin approvals page
      const { data: profs2 } = await adminClient.from("student_profiles").select("user_id").eq("form", batch.class_name).is("deleted_at", null);
      const ids2 = (profs2||[]).map((p:any)=>p.user_id); const { data: t2 } = ids2.length ? await adminClient.from("academic_semesters").select("id,user_id").in("user_id", ids2).eq("name", batch.semester_name) : { data: [] as any[] };
      const semesterIds2 = (t2||[]).map((t:any)=>t.id); const semesterByUser:any = {}; (t2||[]).forEach((t:any)=>{ semesterByUser[t.user_id]=t.id; });
      const { data: grades } = semesterIds2.length ? await adminClient.from("student_grades").select("id,user_id,assessment_score,examination_score,score,grade_code,status").in("semester_id", semesterIds2).eq("subject", batch.subject).eq("upload_batch_id", batchId) : { data: [] as any[] };
      if ((grades||[]).length) {
        const { data: sub } = await adminClient.from("result_submissions").upsert({ department: dept, department_id: hodDeptId, class_name: batch.class_name, subject: batch.subject, semester_name: batch.semester_name, submitted_by: batch.teacher_user_id, status: "approved", reviewed_by: user.id, reviewed_at: now, admin_note: comment, updated_at: now }, { onConflict: "class_name,subject,semester_name" }).select("id").single();
        if (sub?.id) {
          const items = (grades||[]).map((g:any)=>({ submission_id: sub.id, grade_id: g.id, user_id: g.user_id, semester_id: semesterByUser[g.user_id], assessment_score: g.assessment_score, examination_score: g.examination_score, score: g.score, grade_code: g.grade_code, status: "approved" }));
          await adminClient.from("result_submission_items").upsert(items, { onConflict: "submission_id,grade_id" });
        }
      }
    } else {
      const { data: profs } = await adminClient.from("student_profiles").select("user_id").eq("form", batch.class_name).is("deleted_at", null);
      const ids = (profs||[]).map((p:any)=>p.user_id); await ensureSemestersForStudents(batch.semester_name, ids);
      const { data: tRows } = ids.length ? await adminClient.from("academic_semesters").select("id").in("user_id", ids).eq("name", batch.semester_name) : { data: [] as any[] };
      const semesterIds = (tRows||[]).map((t:any)=>t.id);
      if (semesterIds.length) await adminClient.from("student_grades").update({ status: "rejected", reviewed_at: now, reviewed_by: user.id, review_comment: comment, updated_at: now }).in("semester_id", semesterIds).eq("subject", batch.subject).in("status", ["submitted","under_review","approved","draft"]).eq("upload_batch_id", batchId);
      await adminClient.from("result_upload_batches").update({ status: "Returned by HOD", hod_reviewed_at: now, hod_reviewed_by: user.id, hod_comment: comment, updated_at: now }).eq("id", batchId);
    }
    if (batch.teacher_user_id) await notify({ recipient_role: "teacher", recipient_user_id: batch.teacher_user_id, recipient_department: dept, event_type: decision === "approve" ? "result_batch_approved" : "result_batch_returned", title: decision === "approve" ? "Result batch approved by HOD" : "Result batch returned by HOD", body: `${batch.subject} (${batch.class_name}, ${batch.semester_name}) was ${decision === "approve" ? "approved" : "returned"} by HOD.${comment ? " Comment: " + comment : ""}`, link_view: "scores", related_entity_type: "result_upload_batches", related_entity_id: batchId });
    return jsonResponse({ ok: true, status: decision === "approve" ? "HOD Approved" : "Returned by HOD" }, 200, headers);
  }

  if (action === "submit_results_to_admin") {
    const className = String(body.class_name || "").trim();
    const subject = String(body.subject || "").trim();
    const semesterName = String(body.semester_name || "").trim();
    const academicYear = String(body.academic_year || "").trim() || null;
    if (!className || !subject || !semesterName) return jsonResponse({ error: "class_name, subject and semester_name are required." }, 400, headers);
    const assignments = await getDeptAssignments();
    if (!dept) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    if (!inDeptClass(className, assignments)) return jsonResponse({ error: "You are not allowed to access this class/department." }, 403, headers);
    const out = await listRows(className, subject, semesterName);
    if (out.error) return jsonResponse({ error: out.error }, out.status, headers);
    const editable = out.rows.filter((r: any) => r.grade_id);
    if (!editable.length) return jsonResponse({ error: "No results found to submit." }, 400, headers);
    const unapproved = editable.filter((r: any) => r.status !== "approved");
    if (unapproved.length) return jsonResponse({ error: `Approve all ${editable.length} student results before submitting them to the administrator (${unapproved.length} still pending HOD approval).` }, 409, headers);
    const { data: dup } = await adminClient.from("result_submissions")
      .select("id").eq("class_name", className).eq("subject", subject).eq("semester_name", semesterName)
      .eq("status", "pending").maybeSingle();
    if (dup) return jsonResponse({ error: "A pending submission already exists for this class, subject and semester." }, 409, headers);
    const { data: deptRow } = await adminClient.from("departments").select("id").ilike("name", dept).maybeSingle();
    const { data: submission, error: sErr } = await adminClient.from("result_submissions").insert({
      submitted_by: user.id,
      hod_department: dept,
      department_id: deptRow?.id || null,
      class_name: className,
      subject,
      semester_name: semesterName,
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
      try { await adminClient.from("result_workflow_audit").insert({ grade_id: r.grade_id, user_id: r.user_id, semester_id: r.semester_id, subject, action: "under_review", actor_user_id: user.id, actor_role: "hod", comment: "Submitted to administrator" }); } catch (_e) {}
    }
    await notifyAdmins({
      event_type: "result_submission_created",
      title: "New HOD result submission",
      body: `${hod.full_name || dept} submitted ${subject} results for ${className} (${semesterName}) — ${editable.length} students.`,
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
      .from("teacher_class_assignments").select("class_name, programme, semester_name, academic_year").is("is_active", true).limit(1000);
    const { data: semesterRows } = await adminClient.from("academic_semesters").select("name").limit(500);
    const { data: deptClassRows } = hodDeptId
      ? await adminClient.from("department_classes").select("id, name, academic_year, level, status").eq("department_id", hodDeptId).order("name")
      : { data: [] };

    const departments = (deptRows || []).map((d: any) => ({
      id: d.id,
      name: d.name,
      code: d.code || "",
      subjects: (subjectRows || [])
        .filter((s: any) => s.department_id === d.id)
        .map((s: any) => ({ name: s.subject_name, code: s.subject_code || "", type: s.subject_type || "core" })),
    }));
    const collect = (...values: any[]) => [...new Set(values.map((v) => String(v || "").trim()).filter(Boolean))].sort();
    const classes = collect(...(studentRows || []).map((r: any) => r.form), ...(assignmentRows || []).map((r: any) => r.class_name), ...(deptClassRows || []).map((c: any) => c.name));
    const currentYear = new Date().getFullYear();
    const semesters = collect(...(assignmentRows || []).map((r: any) => r.semester_name), ...(semesterRows || []).map((t: any) => t.name), "Semester 1", "Semester 2");
    const academicYears = collect(...(assignmentRows || []).map((r: any) => r.academic_year), ...(deptClassRows || []).map((c: any) => c.academic_year), `${currentYear}/${currentYear + 1}`);
    const programmes = collect(dept, ...(studentRows || []).map((r: any) => r.programme), ...(assignmentRows || []).map((r: any) => r.programme));
    return jsonResponse({ departments, classes, semesters, academic_years: academicYears, programmes, department_classes: deptClassRows || [] }, 200, headers);
  }

  if (["submit_teacher_request", "resubmit_teacher_request", "list_teacher_requests"].includes(action)) {
    return jsonResponse({ error: "HOD accounts cannot create teacher accounts. Teachers register themselves and are approved by an administrator; HODs can only view approved teachers and assign them to subjects." }, 403, headers);
  }

  if (action === "list_approved_teachers") {
    const { data, error } = await adminClient
      .from("teachers")
      .select("user_id, full_name, email, phone, department, approval_status, status, is_active, avatar_url, created_at, approved_at")
      .order("full_name", { ascending: true })
      .limit(500);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not load approved teachers." }, 500, headers); }
    const approved = (data || []).filter((t: any) => {
      const st = String(t.approval_status || t.status || "approved").toLowerCase();
      return t.is_active !== false && (st === "approved" || st === "active" || !st);
    });
    return jsonResponse({ teachers: approved }, 200, headers);
  }

  if (action === "get_teacher_profile") {
    const teacherUserId = String(body.teacher_user_id || "").trim();
    if (!isUuid(teacherUserId)) return jsonResponse({ error: "A valid teacher_user_id is required." }, 400, headers);
    const { data: t, error } = await adminClient.from("teachers")
      .select("user_id, full_name, email, phone, department, department_id, approval_status, status, is_active, avatar_url, registration_source, approved_at, created_at, updated_at")
      .eq("user_id", teacherUserId).maybeSingle();
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not load teacher profile." }, 500, headers); }
    if (!t) return jsonResponse({ error: "Teacher profile not found." }, 404, headers);
    const st = String((t as any).approval_status || (t as any).status || "approved").toLowerCase();
    if (t.is_active === false || !["approved", "active", ""].includes(st)) {
      return jsonResponse({ error: "Only approved active teacher profiles can be viewed." }, 403, headers);
    }
    const { data: assignmentRows } = await adminClient.from("teacher_class_assignments")
      .select("id, class_name, subject, semester_name, department, academic_year, is_active")
      .eq("teacher_user_id", teacherUserId).order("class_name", { ascending: true });
    const deptClasses = await listDeptClasses(true);
    const deptClassNames = new Set(deptClasses.map((c: any) => String(c.name || "").trim().toLowerCase()));
    const deptName = dept.toLowerCase();
    const active = (assignmentRows || []).filter((a: any) => a.is_active !== false);
    const inDept = active.filter((a: any) => {
      const cls = String(a.class_name || "").trim().toLowerCase();
      const dep = String(a.department || "").trim().toLowerCase();
      if (deptClassNames.size && deptClassNames.has(cls)) return true;
      return !!deptName && dep === deptName;
    });
    return jsonResponse({
      read_only: true,
      teacher: { ...t, email: t.email || "" },
      assignments: inDept.map((a: any) => ({
        class_name: a.class_name, subject: a.subject, semester_name: a.semester_name || "",
        academic_year: a.academic_year || "", department: a.department || "",
      })),
      assignments_in_other_departments: active.length - inDept.length,
      department_scope: dept || null,
    }, 200, headers);
  }

  if (action === "delete_teacher") {
    if (!hodDeptId) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const teacherUserId = String(body.teacher_user_id || "").trim();
    const reason = String(body.reason || "").trim();
    if (!isUuid(teacherUserId)) return jsonResponse({ error: "A valid teacher_user_id is required." }, 400, headers);
    if (teacherUserId === user.id) return jsonResponse({ error: "You cannot delete your own account." }, 403, headers);
    if (reason.length < 5 || reason.length > 500) return jsonResponse({ error: "A reason between 5 and 500 characters is required." }, 400, headers);
    const { data: t, error } = await adminClient.from("teachers")
      .select("user_id, full_name, email, department, department_id, is_active, approval_status, status, deleted_at")
      .eq("user_id", teacherUserId).maybeSingle();
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not load teacher account." }, 500, headers); }
    if (!t) return jsonResponse({ error: "Teacher account was not found." }, 404, headers);
    if (t.deleted_at) return jsonResponse({ ok: true, already_deleted: true }, 200, headers);
    const { data: assignmentRows } = await adminClient.from("teacher_class_assignments")
      .select("id, class_name, department, is_active").eq("teacher_user_id", teacherUserId);
    const deptClasses = await listDeptClasses(true);
    const deptClassNames = new Set(deptClasses.map((c: any) => String(c.name || "").trim().toLowerCase()));
    const deptName = dept.toLowerCase();
    const inDept = !!(t.department_id && t.department_id === hodDeptId) ||
      (!!deptName && String(t.department || "").trim().toLowerCase() === deptName) ||
      (assignmentRows || []).some((a: any) => a.is_active !== false && (
        (deptClassNames.size && deptClassNames.has(String(a.class_name || "").trim().toLowerCase())) ||
        (deptName && String(a.department || "").trim().toLowerCase() === deptName)
      ));
    if (!inDept) return jsonResponse({ error: "You can only delete teachers in your department." }, 403, headers);
    const now = new Date().toISOString();
    const { error: uErr } = await adminClient.from("teachers").update({
      is_active: false, status: "inactive", approval_status: "suspended",
      deleted_at: now, deleted_by: user.id, updated_at: now,
    }).eq("user_id", teacherUserId);
    if (uErr) { console.error(uErr.message); return jsonResponse({ error: "Could not delete teacher account." }, 500, headers); }
    const activeIds = (assignmentRows || []).filter((a: any) => a.is_active !== false).map((a: any) => a.id);
    if (activeIds.length) {
      await adminClient.from("teacher_class_assignments")
        .update({ is_active: false, ended_at: now, updated_at: now })
        .in("id", activeIds);
    }
    try { await adminClient.auth.admin.updateUserById(teacherUserId, { ban_duration: "876000h" }); } catch (e) { console.error("Could not ban teacher auth user", e); }
    try {
      await adminClient.from("result_audit_logs").insert({
        actor_user_id: user.id, actor_role: "hod", action: "hod_deleted_teacher",
        entity_type: "teacher", entity_id: teacherUserId,
        details: { teacher_name: t.full_name, department: dept, reason },
      });
    } catch (_e) {}
    await notifyAdmins({
      event_type: "teacher_deleted_by_hod",
      title: "Teacher account deleted by HOD",
      body: `${hod.full_name || dept} deleted teacher ${t.full_name || t.email || teacherUserId} in ${dept}. Reason: ${reason}`,
      link_view: "staff", related_entity_type: "teacher", related_entity_id: teacherUserId,
    });
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (action === "assign_teacher_subject") {
    if (!hodDeptId) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const teacherUserId = String(body.teacher_user_id || "").trim();
    const className = String(body.class_name || "").trim();
    const subject = String(body.subject || "").trim();
    const semesterName = String(body.semester_name || "").trim() || null;
    if (semesterName && semesterName.length > 80) return jsonResponse({ error: "Semester name is too long." }, 400, headers);
    const academicYear = String(body.academic_year || "").trim() || null;
    if (!isUuid(teacherUserId)) return jsonResponse({ error: "Select an approved teacher." }, 400, headers);
    if (!className || !subject) return jsonResponse({ error: "Class and subject are required." }, 400, headers);
    const { data: cls } = await adminClient.from("department_classes")
      .select("id, name, level, academic_year, status, is_active")
      .eq("department_id", hodDeptId).ilike("name", className).eq("status", "active").maybeSingle();
    if (!cls) return jsonResponse({ error: "Select an active class from your department classes." }, 400, headers);
    const deptRow = await adminClient.from("departments").select("id, name").eq("id", hodDeptId).maybeSingle();
    if (!deptRow.data) return jsonResponse({ error: "Your assigned department could not be found." }, 403, headers);
    const department = deptRow.data.name;
    const { data: teacher, error: tErr } = await adminClient
      .from("teachers").select("user_id, full_name, email, department, is_active, approval_status, status")
      .eq("user_id", teacherUserId).maybeSingle();
    if (tErr) { console.error(tErr.message); return jsonResponse({ error: "Could not verify teacher." }, 500, headers); }
    const approval = String(teacher?.approval_status || teacher?.status || "").toLowerCase();
    if (!teacher || teacher.is_active === false || !["approved", "active"].includes(approval)) {
      return jsonResponse({ error: "Only approved, active teachers can be assigned. Pending, rejected, and suspended teachers cannot be assigned." }, 403, headers);
    }
    const { data: deptSubjects } = await adminClient
      .from("department_subjects").select("subject_name").eq("department_id", hodDeptId).eq("is_active", true);
    if ((deptSubjects || []).length) {
      const allowed = (deptSubjects || []).some((s: any) => String(s.subject_name || "").trim().toLowerCase() === subject.toLowerCase());
      if (!allowed) return jsonResponse({ error: "Select an active subject for your department." }, 400, headers);
    }
    const { data: dup } = await adminClient.from("teacher_class_assignments")
      .select("id").eq("teacher_user_id", teacherUserId).ilike("class_name", className)
      .ilike("subject", subject).eq("is_active", true)
      .or(semesterName ? `semester_name.ilike."${semesterName.replace(/"/g, '\\"')}"` : "semester_name.is.null").maybeSingle();
    if (dup) return jsonResponse({ error: "This teacher is already assigned to this class, subject, and semester." }, 409, headers);
    const payload: Record<string, unknown> = {
      teacher_user_id: teacherUserId,
      class_name: className,
      subject,
      semester_name: semesterName,
      department,
      academic_year: academicYear || cls?.academic_year || null,
      programme: department,
      is_active: true,
      updated_at: new Date().toISOString(),
    };
    const { error: iErr } = await adminClient.from("teacher_class_assignments").insert(payload);
    if (iErr) { console.error(iErr.message); return jsonResponse({ error: "Could not assign teacher. " + iErr.message }, 500, headers); }
    await notify({
      recipient_role: "teacher", recipient_user_id: teacherUserId,
      event_type: "teacher_assigned",
      title: "New class/subject assignment",
      body: `${hod.full_name || department} assigned you to teach ${subject} in ${className}${semesterName ? " (" + semesterName + ")" : ""}.`,
      link_view: "scores", related_entity_type: "teacher_class_assignments",
    });
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (action === "remove_teacher_assignment") {
    if (!hodDeptId) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const assignmentId = String(body.assignment_id || "").trim();
    if (!isUuid(assignmentId)) return jsonResponse({ error: "A valid assignment ID is required." }, 400, headers);
    const { data: assignment } = await adminClient
      .from("teacher_class_assignments").select("id, teacher_user_id, class_name, subject, semester_name, department, is_active")
      .eq("id", assignmentId).maybeSingle();
    if (!assignment || assignment.is_active === false) return jsonResponse({ error: "Assignment was not found." }, 404, headers);
    if (String(assignment.department || "").toLowerCase() !== String(hod.department || "").toLowerCase() || !(await activeClassNameAllowed(assignment.class_name))) {
      return jsonResponse({ error: "You can only remove assignments in your department." }, 403, headers);
    }
    const { error } = await adminClient.from("teacher_class_assignments")
      .update({ is_active: false, ended_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", assignmentId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not remove assignment." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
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
  if (action === "create_student") {
    if (!hodDeptId || !dept) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const fullName = String(body.full_name || "").trim();
    const className = String(body.class_name || "").trim();
    const dateOfBirth = String(body.date_of_birth || "").trim() || null;
    const gender = String(body.gender || "").trim() || null;
    const phone = String(body.phone || "").trim() || null;
    const contactEmail = String(body.contact_email || "").trim().toLowerCase() || null;
    const hometown = String(body.hometown || "").trim() || null;
    const guardianName = String(body.guardian_name || "").trim() || null;
    const guardianPhone = String(body.guardian_phone || "").trim() || null;
    const guardianEmail = String(body.guardian_email || "").trim().toLowerCase() || null;
    const houseVal = String(body.house || "").trim() || null;
    const notes = String(body.notes || "").trim() || null;
    const admissionYear = new Date().getFullYear();
    if (fullName.length < 2) return jsonResponse({ error: "Student full name is required." }, 400, headers);
    if (!className) return jsonResponse({ error: "Select an active class from your department classes." }, 400, headers);
    if (!(await activeClassNameAllowed(className))) return jsonResponse({ error: "Select an active class from your department classes." }, 400, headers);
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) return jsonResponse({ error: "Enter a valid contact email." }, 400, headers);
    if (guardianEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardianEmail)) return jsonResponse({ error: "Enter a valid guardian email." }, 400, headers);
    if (houseVal && !["Axorlu", "Gbordzor", "Wenya", "Tamakloe"].includes(houseVal)) return jsonResponse({ error: "Select a valid house." }, 400, headers);

    const { data: dupPending } = await adminClient.from("student_account_requests")
      .select("id").ilike("full_name", fullName).eq("status", "pending").ilike("department", dept).maybeSingle();
    if (dupPending) return jsonResponse({ error: "A pending student request with this name already exists for your department." }, 409, headers);
    const { data: dupProfile } = await adminClient.from("student_profiles")
      .select("user_id").ilike("full_name", fullName).eq("form", className).is("deleted_at", null).maybeSingle();
    if (dupProfile) return jsonResponse({ error: "A student with this name already exists in " + className + "." }, 409, headers);

    const studentId = await allocateStudentId(admissionYear);
    if (!studentId) return jsonResponse({ error: "Could not allocate a student ID. Please try again." }, 500, headers);

    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    const temporaryPassword = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => alphabet[b % alphabet.length]).join("");
    const loginEmail = `${studentId.toLowerCase()}@students.anlo.invalid`;
    const { data: createdUser, error: cErr } = await adminClient.auth.admin.createUser({
      email: loginEmail,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: { full_name: fullName, role: "student" },
    });
    if (cErr || !createdUser?.user) {
      console.error("create_student auth", cErr?.message);
      return jsonResponse({ error: "Student login could not be created." }, 500, headers);
    }
    const studentUserId = createdUser.user.id;
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const { data: clsRow } = await adminClient.from("department_classes")
      .select("level, class_level, academic_year").eq("department_id", hodDeptId).ilike("name", className).maybeSingle();
    const currentLevel = String(clsRow?.level || clsRow?.class_level || "").trim() || null;

    let applicationId: string | null = null;
    const cleanup = async () => {
      try { await adminClient.auth.admin.deleteUser(studentUserId); } catch (_e) {}
      if (applicationId) await adminClient.from("admission_applications").delete().eq("id", applicationId);
      await adminClient.from("student_profiles").delete().eq("user_id", studentUserId);
      await adminClient.from("student_account_requests").delete().eq("approved_student_user_id", studentUserId);
    };

    const { data: application, error: appErr } = await adminClient.from("admission_applications").insert({
      applicant_name: fullName,
      date_of_birth: dateOfBirth || "2000-01-01",
      gender,
      applicant_phone: phone,
      applicant_email: contactEmail,
      home_address: hometown,
      guardian_name: guardianName,
      guardian_phone: guardianPhone,
      guardian_email: guardianEmail,
      programme_choice: dept,
      academic_results: { notes: "Student created by HOD" },
      source: "staff",
      status: "enrolled",
      house: houseVal,
      admission_year: admissionYear,
      student_id: studentId,
      student_user_id: studentUserId,
      submitted_at: now,
      created_at: now,
      updated_at: now,
      enrolled_at: now,
      created_by: user.id,
      reviewed_by: user.id,
    }).select("id").single();
    if (appErr || !application) {
      console.error("create_student application", appErr?.message);
      await cleanup();
      return jsonResponse({ error: "Could not create the student admission record." }, 500, headers);
    }
    applicationId = application.id;

    const { error: profErr } = await adminClient.from("student_profiles").insert({
      user_id: studentUserId,
      student_id: studentId,
      full_name: fullName,
      initials: fullName.charAt(0).toUpperCase(),
      admission_date: today,
      programme: dept,
      current_level: currentLevel || "SHS 1",
      form: className,
      department: dept,
      department_id: hodDeptId,
      gender,
      hometown,
      date_of_birth: dateOfBirth,
      student_phone: phone,
      guardian_name: guardianName,
      guardian_phone: guardianPhone,
      guardian_email: guardianEmail,
      contact_email: contactEmail || guardianEmail,
      house: houseVal,
    });
    if (profErr) {
      console.error("create_student profile", profErr.message);
      await cleanup();
      return jsonResponse({ error: "Could not create the student profile." }, 500, headers);
    }

    await adminClient.from("admission_status_events").insert({
      application_id: applicationId, actor_user_id: user.id, previous_status: "submitted",
      new_status: "enrolled", note: `Student created directly by HOD ${hod.full_name || dept} (${className})`,
    });
    await adminClient.from("student_account_requests").insert({
      requested_by: user.id, hod_department: dept, full_name: fullName, date_of_birth: dateOfBirth,
      gender, phone, contact_email: contactEmail, hometown, guardian_name: guardianName,
      guardian_phone: guardianPhone, guardian_email: guardianEmail, department: dept, programme: dept,
      class_name: className, house: houseVal, notes, status: "approved",
      reviewed_by: user.id, reviewed_at: now, approved_student_user_id: studentUserId,
      approved_student_id: studentId, updated_at: now,
    });

    const parentAccess = await issueParentAccess({
      studentUserId, studentId, studentName: fullName, guardianName, guardianEmail, guardianPhone,
    });
    await saveStudentAccessCredential(studentUserId, studentId, temporaryPassword, user.id);
    await notifyAdmins({
      event_type: "student_created_by_hod",
      title: "Student created by HOD",
      body: `${hod.full_name || dept} created ${fullName} (${studentId}) in ${className}.`,
      link_view: "applications", related_entity_type: "student_profiles", related_entity_id: studentUserId,
    });
    return jsonResponse({
      ok: true, student_id: studentId, user_id: studentUserId,
      temporary_password: temporaryPassword, login_email: loginEmail, parent_access: parentAccess,
    }, 200, headers);
  }

  if (action === "update_student") {
    if (!hodDeptId || !dept) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const studentUserId = String(body.student_user_id || "").trim();
    if (!isUuid(studentUserId)) return jsonResponse({ error: "A valid student ID is required." }, 400, headers);
    const { data: profile } = await adminClient.from("student_profiles").select("*")
      .eq("user_id", studentUserId).is("deleted_at", null).maybeSingle();
    if (!profile) return jsonResponse({ error: "Student not found." }, 404, headers);
    const inDept = (hodDeptId && profile.department_id === hodDeptId) ||
      (profile.department && profile.department === dept) ||
      (profile.form && (await activeClassNameAllowed(profile.form)));
    if (!inDept) return jsonResponse({ error: "You can only edit students in your department." }, 403, headers);

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    const appPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    const setIfProvided = (field: string, appField?: string, transform?: (v: string) => unknown) => {
      if (body[field] === undefined) return;
      const val = String(body[field] || "").trim();
      patch[field] = transform ? transform(val) : (val || null);
      if (appField) appPatch[appField] = patch[field];
    };
    setIfProvided("full_name", "applicant_name");
    setIfProvided("date_of_birth", "date_of_birth");
    setIfProvided("gender", "gender");
    setIfProvided("hometown", "home_address");
    setIfProvided("student_phone", "applicant_phone");
    setIfProvided("contact_email", "applicant_email", (v) => v.toLowerCase() || null);
    setIfProvided("guardian_name", "guardian_name");
    setIfProvided("guardian_phone", "guardian_phone");
    setIfProvided("guardian_email", "guardian_email", (v) => v.toLowerCase() || null);
    setIfProvided("house", "house");
    if (body.class_name !== undefined || body.form !== undefined) {
      const className = String(body.class_name || body.form || "").trim();
      if (!className || !(await activeClassNameAllowed(className))) {
        return jsonResponse({ error: "Select an active class from your department classes." }, 400, headers);
      }
      patch.form = className;
      const { data: clsRow } = await adminClient.from("department_classes")
        .select("level, class_level").eq("department_id", hodDeptId).ilike("name", className).maybeSingle();
      patch.current_level = String(clsRow?.level || clsRow?.class_level || "").trim() || (profile.current_level || "SHS 1");
    }
    patch.department = dept;
    patch.department_id = hodDeptId;
    patch.programme = dept;

    if (patch.full_name !== undefined && String(patch.full_name || "").length < 2) {
      return jsonResponse({ error: "Student full name is required." }, 400, headers);
    }
    if (patch.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(patch.contact_email))) {
      return jsonResponse({ error: "Enter a valid contact email." }, 400, headers);
    }
    if (patch.guardian_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(patch.guardian_email))) {
      return jsonResponse({ error: "Enter a valid guardian email." }, 400, headers);
    }
    if (patch.house && !["Axorlu", "Gbordzor", "Wenya", "Tamakloe"].includes(String(patch.house))) {
      return jsonResponse({ error: "Select a valid house." }, 400, headers);
    }
    if (patch.full_name) patch.initials = String(patch.full_name).charAt(0).toUpperCase();

    const { data: updated, error: uErr } = await adminClient.from("student_profiles")
      .update(patch).eq("user_id", studentUserId).select("*").maybeSingle();
    if (uErr || !updated) {
      console.error("update_student profile", uErr?.message);
      return jsonResponse({ error: "Could not update student profile." }, 500, headers);
    }
    await adminClient.from("admission_applications").update(appPatch).eq("student_user_id", studentUserId);

    let parentAccess: any = null;
    const newGuardianEmail = String(updated.guardian_email || "").trim().toLowerCase() || null;
    if (body.guardian_email !== undefined && newGuardianEmail && newGuardianEmail !== String(profile.guardian_email || "").trim().toLowerCase()) {
      parentAccess = await issueParentAccess({
        studentUserId, studentId: String(updated.student_id || ""), studentName: String(updated.full_name || "Student"),
        guardianName: updated.guardian_name, guardianEmail: newGuardianEmail, guardianPhone: updated.guardian_phone,
      });
    }
    await notifyAdmins({
      event_type: "student_updated_by_hod",
      title: "Student updated by HOD",
      body: `${hod.full_name || dept} updated the profile of ${updated.full_name} (${updated.student_id || ""}).`,
      link_view: "applications", related_entity_type: "student_profiles", related_entity_id: studentUserId,
    });
    return jsonResponse({ ok: true, student: updated, parent_access: parentAccess }, 200, headers);
  }

  if (action === "get_student_profile") {
    if (!dept) return jsonResponse({ error: "Your HOD account has no department assigned." }, 403, headers);
    const studentUserId = String(body.user_id || "").trim();
    if (!isUuid(studentUserId)) return jsonResponse({ error: "A valid student ID is required." }, 400, headers);
    const assignments = await getDeptAssignments();
    const classNames = new Set(assignments.map((a: any) => a.class_name));
    const { data: profile } = await adminClient.from("student_profiles").select("*").eq("user_id", studentUserId).is("deleted_at", null).maybeSingle();
    if (!profile) return jsonResponse({ error: "Student not found." }, 404, headers);
    const allowed = (hodDeptId && profile.department_id === hodDeptId) ||
      (profile.department && profile.department === dept) || (profile.form && classNames.has(profile.form));
    if (!allowed) return jsonResponse({ error: "You are not allowed to view this student profile." }, 403, headers);
    return jsonResponse({ profile }, 200, headers);
  }

  return jsonResponse({ error: "Unknown action." }, 400, headers);
});
