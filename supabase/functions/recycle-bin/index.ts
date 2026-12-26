import { createClient } from "npm:@supabase/supabase-js@2";

// Role-aware record editing + unified recycle bin for admin, HOD, and teacher portals.
// Service role only; every action verifies the caller's role and record scope.

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const allowedOrigins = new Set([
  "http://127.0.0.1:8000",
  "http://localhost:8000",
  "https://theodoreweto.github.io",
]);

const adminClient = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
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

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function cleanText(value: unknown, max = 300): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

type Role = "admin" | "hod" | "teacher";
type Scope =
  | "global"
  | "department"
  | "department_ref"
  | "actor"
  | "students"
  | "grades"
  | "assignments"
  | "staff_teachers"
  | "requests"
  | "applications"
  | "student_profile";

type EntityDef = {
  table: string;
  pk: string;
  label: string;
  roles: Role[];
  scope: Scope;
  editable: string[];
  columns: string[];
  authColumn?: string;
  deptColumn?: string;
  actorColumn?: string;
  softDeleteStudent?: boolean;
};

const ALL_ROLES: Role[] = ["admin", "hod", "teacher"];
const ADMIN_ONLY: Role[] = ["admin"];

// Explicit editable column lists prevent edits to primary keys, auth links, and system counters.
const ENTITIES: Record<string, EntityDef> = {
  departments: {
    table: "departments", pk: "id", label: "Departments / programmes", roles: ALL_ROLES, scope: "department",
    deptColumn: "name",
    columns: ["id", "name", "code", "description", "is_active", "created_at", "updated_at"],
    editable: ["name", "code", "description", "is_active"],
  },
  department_subjects: {
    table: "department_subjects", pk: "id", label: "Department subjects / courses", roles: ALL_ROLES, scope: "department_ref",
    deptColumn: "department_id",
    columns: ["id", "department_id", "subject_name", "subject_code", "subject_type", "is_active", "created_at", "updated_at"],
    editable: ["subject_name", "subject_code", "subject_type", "is_active"],
  },
  hods: {
    table: "hods", pk: "user_id", label: "HOD accounts", roles: ADMIN_ONLY, scope: "global", authColumn: "user_id",
    columns: ["user_id", "full_name", "email", "department", "is_active", "staff_id", "phone", "created_at", "updated_at"],
    editable: ["full_name", "email", "department", "is_active", "staff_id", "phone"],
  },
  admissions_staff: {
    table: "admissions_staff", pk: "user_id", label: "Admin staff accounts", roles: ADMIN_ONLY, scope: "global", authColumn: "user_id",
    columns: ["user_id", "role", "is_active", "created_at"],
    editable: ["role", "is_active"],
  },
  teachers: {
    table: "teachers", pk: "user_id", label: "Teacher accounts", roles: ALL_ROLES, scope: "staff_teachers", authColumn: "user_id",
    columns: ["user_id", "full_name", "email", "phone", "is_active", "status", "staff_id", "department", "created_at", "updated_at"],
    editable: ["full_name", "email", "phone", "is_active", "status", "staff_id", "department"],
  },
  teacher_class_assignments: {
    table: "teacher_class_assignments", pk: "id", label: "Teacher class assignments", roles: ALL_ROLES, scope: "assignments",
    columns: ["id", "teacher_user_id", "class_name", "subject", "semester_name", "department", "academic_year", "programme", "is_active", "ended_at", "created_at", "updated_at"],
    editable: ["class_name", "subject", "semester_name", "department", "academic_year", "programme", "is_active", "ended_at"],
  },
  student_profiles: {
    table: "student_profiles", pk: "user_id", label: "Student profiles", roles: ALL_ROLES, scope: "student_profile",
    authColumn: "user_id", softDeleteStudent: true,
    columns: ["user_id", "student_id", "full_name", "initials", "admission_date", "programme", "current_level", "form", "gender", "hometown", "date_of_birth", "year_of_completion", "student_phone", "guardian_name", "guardian_phone", "contact_email", "house", "avatar_url", "class_rank", "class_size", "created_at", "updated_at", "deleted_at", "deleted_by", "deleted_reason", "department"],
    editable: ["student_id", "full_name", "initials", "admission_date", "programme", "current_level", "form", "gender", "hometown", "date_of_birth", "year_of_completion", "student_phone", "guardian_name", "guardian_phone", "contact_email", "house", "avatar_url", "class_rank", "class_size", "department"],
  },
  admission_applications: {
    table: "admission_applications", pk: "id", label: "Admission applications", roles: ["admin", "hod"], scope: "applications",
    columns: ["id", "applicant_name", "date_of_birth", "gender", "applicant_phone", "applicant_email", "home_address", "guardian_name", "guardian_phone", "guardian_email", "previous_school", "programme_choice", "academic_results", "source", "status", "admission_year", "student_id", "student_user_id", "created_by", "reviewed_by", "decision_notes", "submitted_at", "created_at", "updated_at", "enrolled_at", "house"],
    editable: ["applicant_name", "date_of_birth", "gender", "applicant_phone", "applicant_email", "home_address", "guardian_name", "guardian_phone", "guardian_email", "previous_school", "programme_choice", "academic_results", "status", "admission_year", "decision_notes", "house"],
  },
  admission_application_documents: {
    table: "admission_application_documents", pk: "id", label: "Application documents", roles: ADMIN_ONLY, scope: "global",
    columns: ["id", "application_id", "object_path", "original_filename", "content_type", "size_bytes", "uploaded_at"],
    editable: ["original_filename", "content_type"],
  },
  admission_status_events: {
    table: "admission_status_events", pk: "id", label: "Application status history", roles: ADMIN_ONLY, scope: "global",
    columns: ["id", "application_id", "actor_user_id", "previous_status", "new_status", "note", "created_at"],
    editable: ["note"],
  },
  student_grades: {
    table: "student_grades", pk: "id", label: "Student grades / results", roles: ALL_ROLES, scope: "grades",
    columns: ["id", "grade_id", "user_id", "semester_id", "subject", "assessment_score", "assessment_max", "examination_score", "examination_max", "score", "grade_code", "class_average", "teacher_name", "teacher_comment", "is_published", "updated_at", "status", "submitted_at", "submitted_by", "reviewed_at", "reviewed_by", "review_comment", "approved_at", "approved_by", "published_at", "published_by"],
    editable: ["subject", "assessment_score", "assessment_max", "examination_score", "examination_max", "score", "grade_code", "class_average", "teacher_name", "teacher_comment", "status", "review_comment"],
  },
  academic_semesters: {
    table: "academic_semesters", pk: "id", label: "Student academic semesters", roles: ALL_ROLES, scope: "students",
    columns: ["id", "user_id", "name", "week", "total_weeks", "average", "aggregate", "next_exam_date", "is_current", "created_at"],
    editable: ["name", "week", "total_weeks", "average", "aggregate", "next_exam_date", "is_current"],
  },
  announcements: {
    table: "announcements", pk: "id", label: "Announcements", roles: ALL_ROLES, scope: "global",
    columns: ["id", "user_id", "category", "title", "body", "source", "published_at", "created_at"],
    editable: ["category", "title", "body", "source", "published_at"],
  },
  attendance_records: {
    table: "attendance_records", pk: "id", label: "Attendance records", roles: ALL_ROLES, scope: "students",
    columns: ["id", "user_id", "semester_id", "week_number", "subject", "present", "absent", "updated_at"],
    editable: ["semester_id", "week_number", "subject", "present", "absent"],
  },
  fee_items: {
    table: "fee_items", pk: "id", label: "Fee items", roles: ALL_ROLES, scope: "students",
    columns: ["id", "user_id", "semester_id", "description", "amount", "amount_paid", "note", "created_at"],
    editable: ["semester_id", "description", "amount", "amount_paid", "note"],
  },
  fee_payments: {
    table: "fee_payments", pk: "id", label: "Fee payments", roles: ALL_ROLES, scope: "students",
    columns: ["id", "user_id", "receipt_number", "amount", "payment_method", "status", "provider_reference", "paid_at", "created_at"],
    editable: ["receipt_number", "amount", "payment_method", "status", "provider_reference", "paid_at"],
  },
  student_assignments: {
    table: "student_assignments", pk: "id", label: "Student assignments", roles: ALL_ROLES, scope: "students",
    columns: ["id", "user_id", "subject", "title", "due_at", "status", "submitted_at", "created_at"],
    editable: ["subject", "title", "due_at", "status", "submitted_at"],
  },
  student_preferences: {
    table: "student_preferences", pk: "user_id", label: "Student preferences", roles: ALL_ROLES, scope: "students",
    columns: ["user_id", "theme", "notifications", "updated_at"],
    editable: ["theme", "notifications"],
  },
  timetable_entries: {
    table: "timetable_entries", pk: "id", label: "Timetable entries", roles: ALL_ROLES, scope: "students",
    columns: ["id", "user_id", "weekday", "period", "starts_at", "ends_at", "subject", "teacher_name", "entry_type"],
    editable: ["weekday", "period", "starts_at", "ends_at", "subject", "teacher_name", "entry_type"],
  },
  parents: {
    table: "parents", pk: "user_id", label: "Parent accounts", roles: ADMIN_ONLY, scope: "global", authColumn: "user_id",
    columns: ["user_id", "full_name", "email", "phone", "is_active", "created_at", "updated_at"],
    editable: ["full_name", "email", "phone", "is_active"],
  },
  parent_student_links: {
    table: "parent_student_links", pk: "id", label: "Parent-student links", roles: ADMIN_ONLY, scope: "global",
    columns: ["id", "parent_user_id", "student_user_id", "relationship", "is_active", "created_at", "updated_at"],
    editable: ["relationship", "is_active"],
  },
  teacher_account_requests: {
    table: "teacher_account_requests", pk: "id", label: "Teacher account requests", roles: ["admin", "hod"], scope: "requests",
    actorColumn: "requested_by",
    columns: ["id", "requested_by", "hod_department", "full_name", "staff_id", "email", "phone", "department", "programme", "class_name", "subject", "semester_name", "academic_year", "notes", "status", "admin_note", "reviewed_by", "reviewed_at", "approved_teacher_user_id", "created_at", "updated_at"],
    editable: ["full_name", "staff_id", "email", "phone", "department", "programme", "class_name", "subject", "semester_name", "academic_year", "notes", "status", "admin_note"],
  },
  student_account_requests: {
    table: "student_account_requests", pk: "id", label: "Student account requests", roles: ["admin", "hod"], scope: "requests",
    actorColumn: "requested_by",
    columns: ["id", "requested_by", "hod_department", "full_name", "date_of_birth", "gender", "phone", "contact_email", "hometown", "guardian_name", "guardian_phone", "guardian_email", "department", "programme", "class_name", "house", "notes", "status", "admin_note", "reviewed_by", "reviewed_at", "approved_student_user_id", "approved_student_id", "created_at", "updated_at"],
    editable: ["full_name", "date_of_birth", "gender", "phone", "contact_email", "hometown", "guardian_name", "guardian_phone", "guardian_email", "department", "programme", "class_name", "house", "notes", "status", "admin_note"],
  },
};

type Actor = {
  role: Role;
  userId: string;
  name: string;
  department: string;
  studentIds: Set<string> | null;
  deptIds: Set<string> | null;
  hodTeacherIds: Set<string> | null;
  classNames: string[];
};

function labelFor(def: EntityDef, row: Record<string, any>): string {
  const candidates = ["full_name", "title", "name", "subject_name", "applicant_name", "description", "subject", "class_name", "student_id", "email"];
  for (const key of candidates) {
    if (typeof row[key] === "string" && row[key].trim()) return row[key].trim().slice(0, 160);
  }
  return `${def.label} ${String(row[def.pk] || "")}`.slice(0, 160);
}

function departmentOf(def: EntityDef, row: Record<string, any>, actor: Actor): string | null {
  const value = row.department || row.hod_department || row.programme || row.programme_choice || null;
  if (typeof value === "string" && value.trim()) return value.trim();
  if (def.scope === "students" || def.scope === "student_profile" || def.scope === "grades") {
    // Best-effort scope hint for the recycle bin filter.
    return actor.department || null;
  }
  return null;
}

async function buildActor(userId: string): Promise<Actor | null> {
  const { data: staff } = await adminClient!
    .from("admissions_staff").select("role,is_active").eq("user_id", userId).maybeSingle();
  if (staff && staff.is_active) {
    return { role: "admin", userId, name: "Admin", department: "",
      studentIds: null, deptIds: null, hodTeacherIds: null, classNames: [] };
  }
  const { data: hod } = await adminClient!
    .from("hods").select("full_name,department,is_active").eq("user_id", userId).maybeSingle();
  if (hod && hod.is_active) {
    const dept = String(hod.department || "").trim();
    const { data: students } = await adminClient!
      .from("student_profiles").select("user_id,department,form").is("deleted_at", null).limit(2000);
    const { data: assignments } = await adminClient!
      .from("teacher_class_assignments").select("class_name,teacher_user_id,department").is("is_active", true).limit(1000);
    const { data: deptRows } = await adminClient!
      .from("departments").select("id,name").eq("is_active", true);
    const classNames = new Set<string>();
    const hodTeacherIds = new Set<string>();
    for (const a of assignments || []) {
      if (String(a.department || "").trim() === dept) {
        if (a.class_name) classNames.add(String(a.class_name).trim());
        if (a.teacher_user_id) hodTeacherIds.add(String(a.teacher_user_id));
      }
    }
    for (const s of students || []) {
      if (dept && String(s.department || "").trim() === dept && s.form) classNames.add(String(s.form).trim());
    }
    const studentIds = new Set<string>();
    for (const s of students || []) {
      const sDept = String(s.department || "").trim();
      const sForm = String(s.form || "").trim();
      if ((dept && sDept === dept) || (sForm && classNames.has(sForm))) studentIds.add(String(s.user_id));
    }
    const deptIds = new Set<string>(
      (deptRows || []).filter((d: any) => dept && String(d.name || "").trim() === dept).map((d: any) => String(d.id)),
    );
    return { role: "hod", userId, name: String(hod.full_name || "HOD"), department: dept,
      studentIds, deptIds, hodTeacherIds, classNames: Array.from(classNames) };
  }
  const { data: teacher } = await adminClient!
    .from("teachers").select("full_name,department,is_active,status").eq("user_id", userId).maybeSingle();
  if (teacher && teacher.is_active && teacher.status !== "inactive") {
    const dept = String(teacher.department || "").trim();
    const { data: assignments } = await adminClient!
      .from("teacher_class_assignments").select("class_name").eq("teacher_user_id", userId).is("is_active", true).limit(300);
    const classNames = Array.from(new Set(
      (assignments || []).map((a: any) => String(a.class_name || "").trim()).filter(Boolean),
    ));
    const { data: students } = await adminClient!
      .from("student_profiles").select("user_id,form").is("deleted_at", null).limit(2000);
    const studentIds = new Set<string>(
      (students || []).filter((s: any) => classNames.includes(String(s.form || "").trim())).map((s: any) => String(s.user_id)),
    );
    const { data: deptRows } = await adminClient!
      .from("departments").select("id,name").eq("is_active", true);
    const deptIds = new Set<string>(
      (deptRows || []).filter((d: any) => dept && String(d.name || "").trim() === dept).map((d: any) => String(d.id)),
    );
    return { role: "teacher", userId, name: String(teacher.full_name || "Teacher"), department: dept,
      studentIds, deptIds, hodTeacherIds: null, classNames };
  }
  return null;
}

function inScope(def: EntityDef, row: Record<string, any>, actor: Actor): boolean {
  if (!def.roles.includes(actor.role)) return false;
  if (actor.role === "admin") return true;
  switch (def.scope) {
    case "global": return true;
    case "department":
      return Boolean(actor.department) && String(row[def.deptColumn || "department"] || "").trim() === actor.department;
    case "department_ref":
      return Boolean(actor.deptIds && actor.deptIds.has(String(row[def.deptColumn || "department_id"] || "")));
    case "actor":
      return String(row[def.actorColumn || "user_id"] || "") === actor.userId;
    case "students":
      return Boolean(actor.studentIds && actor.studentIds.has(String(row[def.actorColumn || "user_id"] || "")));
    case "student_profile":
      return Boolean(actor.studentIds && actor.studentIds.has(String(row.user_id || ""))) ||
        (actor.role === "teacher" && row.user_id === actor.userId);
    case "grades":
      return Boolean(actor.studentIds && actor.studentIds.has(String(row.user_id || ""))) ||
        row.submitted_by === actor.userId ||
        (actor.role === "teacher" && row.teacher_user_id === actor.userId) ||
        (actor.role === "teacher" && actor.name && String(row.teacher_name || "") === actor.name);
    case "assignments":
      if (actor.role === "teacher") return row.teacher_user_id === actor.userId;
      return String(row.department || "").trim() === actor.department ||
        Boolean(actor.hodTeacherIds && actor.hodTeacherIds.has(String(row.teacher_user_id || "")));
    case "staff_teachers":
      if (actor.role === "teacher") return row.user_id === actor.userId;
      return String(row.department || "").trim() === actor.department ||
        Boolean(actor.hodTeacherIds && actor.hodTeacherIds.has(String(row.user_id || "")));
    case "requests":
      return row.requested_by === actor.userId;
    case "applications":
      return actor.role === "hod" && Boolean(actor.department) &&
        String(row.programme_choice || "").trim() === actor.department;
    default: return false;
  }
}

function canSeeBin(item: Record<string, any>, actor: Actor): boolean {
  if (actor.role === "admin") return true;
  const binDef = ENTITIES[String(item.entity_type || "")];
  if (!binDef || !binDef.roles.includes(actor.role)) return false;
  const snap = item.snapshot && typeof item.snapshot === "object" ? item.snapshot : {};
  if (item.deleted_by === actor.userId) return true;
  if (actor.department && String(item.scope_department || "").trim() === actor.department) return true;
  if (actor.role === "hod" && snap.requested_by === actor.userId) return true;
  if (actor.role === "teacher") {
    if (snap.user_id === actor.userId || snap.teacher_user_id === actor.userId || snap.submitted_by === actor.userId) return true;
    if (snap.user_id && actor.studentIds && actor.studentIds.has(String(snap.user_id))) return true;
  }
  return false;
}

function castPatchValue(column: string, value: any): any {
  if (value === null || value === "") return null;
  if (typeof value === "object" && !Array.isArray(value)) return value;
  if (column === "is_active" || column === "is_published" || column === "is_current") {
    return value === true || value === "true" || value === "1" || value === 1;
  }
  if (/(_score|_max|_average|amount|amount_paid|week|total_weeks|average|aggregate|class_rank|class_size|admission_year|week_number|present|absent|weekday|period)$/.test(column)) {
    const num = Number(value);
    return Number.isFinite(num) ? num : value;
  }
  return typeof value === "string" ? value.slice(0, 10000) : value;
}

async function audit(
  action: "edited" | "deleted" | "recovered" | "purged",
  entityType: string,
  entityId: string,
  displayLabel: string,
  actor: Actor,
  detail: Record<string, unknown> = {},
) {
  await adminClient!.from("recycle_bin_audit").insert({
    entity_type: entityType,
    entity_id: entityId,
    display_label: displayLabel,
    action,
    actor_user_id: actor.userId,
    actor_role: actor.role,
    actor_name: actor.name,
    detail,
  });
}

async function removeStorageForApplication(applicationId: string) {
  const { data: docs } = await adminClient!
    .from("admission_application_documents").select("object_path").eq("application_id", applicationId);
  const paths = (docs || []).map((d: any) => String(d.object_path || "")).filter(Boolean);
  if (paths.length) {
    const { error } = await adminClient!.storage.from("admission-documents").remove(paths);
    if (error) console.error("recycle-bin storage remove", error.message);
  }
}

async function purgeStudentAccount(userId: string) {
  const { data: linked } = await adminClient!
    .from("admission_applications").select("id").eq("student_user_id", userId);
  for (const app of linked || []) {
    await removeStorageForApplication(String(app.id));
    await adminClient!.from("admission_applications").delete().eq("id", app.id);
  }
  const { error: profileError } = await adminClient!
    .from("student_profiles").delete().eq("user_id", userId);
  if (profileError) throw new Error(profileError.message || "Could not permanently delete the student profile.");
  await adminClient!.from("student_account_requests").delete().eq("approved_student_user_id", userId);
  const { error } = await adminClient!.auth.admin.deleteUser(userId);
  if (error) console.error("purgeStudentAccount auth", error.status, error.message);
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
  const actor = await buildActor(userData.user.id);
  if (!actor) return jsonResponse({ error: "This account is not authorized to manage records." }, 403, headers);

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return jsonResponse({ error: "Invalid JSON body." }, 400, headers);
    body = parsed as Record<string, unknown>;
  } catch { return jsonResponse({ error: "Invalid JSON." }, 400, headers); }

  const action = String(body.action || "");
  const entityType = String(body.entity_type || "");

  if (action === "get_catalog") {
    const entities = Object.entries(ENTITIES)
      .filter(([, def]) => def.roles.includes(actor.role))
      .map(([type, def]) => ({ type, label: def.label, columns: def.columns, editable: def.editable, pk: def.pk }));
    return jsonResponse({ role: actor.role, name: actor.name, department: actor.department, entities }, 200, headers);
  }

  const def = ENTITIES[entityType];
  if (!def) return jsonResponse({ error: "Unknown record type." }, 400, headers);
  if (!def.roles.includes(actor.role)) return jsonResponse({ error: "You are not allowed to manage this record type." }, 403, headers);

  async function findRow(entityId: string): Promise<Record<string, any> | null> {
    let query = adminClient!.from(def.table).select("*");
    if (def.softDeleteStudent) query = query.is("deleted_at", null);
    if (isUuid(entityId)) {
      // Try pk first; if pk is not uuid the fallback below handles text keys.
      const byPk = await query.eq(def.pk, entityId).maybeSingle();
      if (!byPk.error && byPk.data) {
        const row = byPk.data as Record<string, any>;
        return inScope(def, row, actor) ? row : null;
      }
    }
    const all = await query.limit(1000);
    if (all.error) throw new Error(all.error.message);
    const match = (all.data || []).find((r: any) => String(r[def.pk]) === entityId);
    return match && inScope(def, match as Record<string, any>, actor) ? (match as Record<string, any>) : null;
  }

  if (action === "list_records") {
    const search = cleanText(body.search, 120)?.toLowerCase() || "";
    const limit = Math.min(Math.max(Number(body.limit) || 120, 1), 300);
    let query = adminClient!.from(def.table).select("*");
    if (def.softDeleteStudent) query = query.is("deleted_at", null);
    if (!search) query = query.limit(1000);
    const { data, error } = await query.order(def.pk, { ascending: true });
    if (error) { console.error("list_records", error.message); return jsonResponse({ error: error.message }, 500, headers); }
    let rows = ((data || []) as Record<string, any>[]).filter((r) => inScope(def, r, actor));
    if (search) {
      rows = rows.filter((r) => Object.values(r).some((v) => v != null && String(v).toLowerCase().includes(search)));
    }
    return jsonResponse({ rows: rows.slice(0, limit), columns: def.columns, editable: def.editable, pk: def.pk }, 200, headers);
  }

  if (action === "update_record") {
    const entityId = String(body.entity_id || "").trim();
    const patch = body.patch;
    if (!entityId || !patch || typeof patch !== "object" || Array.isArray(patch)) {
      return jsonResponse({ error: "A record ID and update fields are required." }, 400, headers);
    }
    const row = await findRow(entityId);
    if (!row) return jsonResponse({ error: "Record not found or outside your access scope." }, 404, headers);
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
      if (!def.editable.includes(key)) return jsonResponse({ error: `Field "${key}" cannot be edited.` }, 400, headers);
      clean[key] = castPatchValue(key, value);
    }
    if (!Object.keys(clean).length) return jsonResponse({ error: "No editable fields supplied." }, 400, headers);
    if (def.columns.includes("updated_at")) clean.updated_at = new Date().toISOString();
    const { data: updated, error } = await adminClient!
      .from(def.table).update(clean).eq(def.pk, entityId).select("*").maybeSingle();
    if (error) { console.error("update_record", error.message); return jsonResponse({ error: error.message }, 400, headers); }
    await audit("edited", entityType, entityId, labelFor(def, row), actor, { fields: Object.keys(clean) });
    return jsonResponse({ ok: true, row: updated }, 200, headers);
  }

  if (action === "delete_record") {
    const entityId = String(body.entity_id || "").trim();
    const reason = cleanText(body.reason, 500);
    if (!entityId) return jsonResponse({ error: "A record ID is required." }, 400, headers);
    const row = await findRow(entityId);
    if (!row) return jsonResponse({ error: "Record not found or outside your access scope." }, 404, headers);
    if (actor.role !== "admin" && (def.table === "hods" || def.table === "admissions_staff")) {
      return jsonResponse({ error: "Only admins can modify admin/HOD accounts." }, 403, headers);
    }

    const label = labelFor(def, row);
    if (def.authColumn && isUuid(row[def.authColumn])) {
      const { error: banError } = await adminClient!.auth.admin.updateUserById(String(row[def.authColumn]), {
        ban_duration: "876000h",
      });
      if (banError) console.error("delete_record ban", banError.status);
    }
    if (def.softDeleteStudent) {
      const { error } = await adminClient!.from(def.table).update({
        deleted_at: new Date().toISOString(),
        deleted_by: actor.userId,
        deleted_reason: reason,
      }).eq(def.pk, entityId);
      if (error) return jsonResponse({ error: error.message }, 500, headers);
    } else {
      const { error } = await adminClient!.from(def.table).delete().eq(def.pk, entityId);
      if (error) { console.error("delete_record", error.message); return jsonResponse({ error: error.message }, 400, headers); }
    }

    const { error: binError } = await adminClient!.from("recycle_bin_items").upsert({
      entity_type: entityType,
      entity_id: entityId,
      display_label: label,
      scope_department: departmentOf(def, row, actor) || actor.department || null,
      deleted_by: actor.userId,
      deleted_by_role: actor.role,
      deleted_by_name: actor.name,
      deleted_reason: reason,
      snapshot: row,
      deleted_at: new Date().toISOString(),
    }, { onConflict: "entity_type,entity_id" });
    if (binError) { console.error("delete_record bin", binError.message); return jsonResponse({ error: "Deleted but could not save to recycle bin: " + binError.message }, 500, headers); }
    await audit("deleted", entityType, entityId, label, actor, { reason });
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (action === "list_deleted") {
    let query = adminClient!.from("recycle_bin_items").select("*").order("deleted_at", { ascending: false }).limit(300);
    const filter = String(body.entity_type || "").trim();
    if (filter && ENTITIES[filter]) query = query.eq("entity_type", filter);
    const { data, error } = await query;
    if (error) { console.error("list_deleted", error.message); return jsonResponse({ error: error.message }, 500, headers); }
    const items = ((data || []) as Record<string, any>[]).filter((item) => canSeeBin(item, actor));
    return jsonResponse({ items }, 200, headers);
  }

  const binId = String(body.bin_id || "").trim();
  let binItem: Record<string, any> | null = null;
  if (action === "recover" || action === "purge") {
    if (!isUuid(binId)) return jsonResponse({ error: "A valid recycle bin item ID is required." }, 400, headers);
    const { data, error } = await adminClient!
      .from("recycle_bin_items").select("*").eq("id", binId).maybeSingle();
    if (error || !data) return jsonResponse({ error: "Recycle bin item not found." }, 404, headers);
    if (!canSeeBin(data as Record<string, any>, actor)) return jsonResponse({ error: "This item is outside your access scope." }, 403, headers);
    binItem = data as Record<string, any>;
    if (!ENTITIES[String(binItem.entity_type)]) return jsonResponse({ error: "Unknown record type." }, 400, headers);
  }

  if (action === "recover" && binItem) {
    const binDef = ENTITIES[String(binItem.entity_type)];
    const snapshot = { ...(binItem.snapshot as Record<string, any>) };
    delete snapshot.deleted_at;
    delete snapshot.deleted_by;
    delete snapshot.deleted_reason;
    if (binDef.authColumn && isUuid(snapshot[binDef.authColumn])) {
      const { error: unbanError } = await adminClient!.auth.admin.updateUserById(String(snapshot[binDef.authColumn]), {
        ban_duration: "none",
      });
      if (unbanError) console.error("recover unban", unbanError.status);
    }
    if (binDef.softDeleteStudent) {
      snapshot.deleted_at = null;
      snapshot.deleted_by = null;
      snapshot.deleted_reason = null;
      snapshot.updated_at = new Date().toISOString();
    }
    const { error } = await adminClient!.from(binDef.table).upsert(snapshot, { onConflict: binDef.pk });
    if (error) { console.error("recover upsert", error.message); return jsonResponse({ error: error.message }, 400, headers); }
    await adminClient!.from("recycle_bin_items").delete().eq("id", binId);
    await audit("recovered", binDef.table === "student_profiles" ? "student_profiles" : String(binItem.entity_type),
      String(binItem.entity_id), String(binItem.display_label || ""), actor);
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (action === "purge" && binItem) {
    const binDef = ENTITIES[String(binItem.entity_type)];
    const snapshot = (binItem.snapshot || {}) as Record<string, any>;
    if (binDef.softDeleteStudent && isUuid(snapshot.user_id)) {
      try { await purgeStudentAccount(String(snapshot.user_id)); }
      catch (e: any) { return jsonResponse({ error: e.message || "Could not permanently delete student." }, 500, headers); }
    } else {
      if (binDef.table === "admission_applications" && isUuid(snapshot.id)) {
        await removeStorageForApplication(String(snapshot.id));
      }
      const { error: delError } = await adminClient!.from(binDef.table).delete().eq(binDef.pk, String(binItem.entity_id));
      if (delError) { console.error("purge row", delError.message); return jsonResponse({ error: delError.message }, 400, headers); }
      if (binDef.authColumn && isUuid(snapshot[binDef.authColumn])) {
        const { error: authError } = await adminClient!.auth.admin.deleteUser(String(snapshot[binDef.authColumn]));
        if (authError) console.error("purge auth", authError.status);
      }
    }
    await adminClient!.from("recycle_bin_items").delete().eq("id", binId);
    await audit("purged", String(binItem.entity_type), String(binItem.entity_id), String(binItem.display_label || ""), actor);
    return jsonResponse({ ok: true }, 200, headers);
  }

  return jsonResponse({ error: "Unsupported action." }, 400, headers);
});
