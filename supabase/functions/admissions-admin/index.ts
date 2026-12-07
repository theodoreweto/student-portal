import { createClient } from "npm:@supabase/supabase-js@2";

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
  if (origin && allowedOrigins.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return headers;
}

function jsonResponse(body: unknown, status: number, headers: Headers) {
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify(body), { status, headers });
}

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function optionalText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  return cleaned && cleaned.length <= maxLength ? cleaned : null;
}

function invalidTextField(
  input: Record<string, unknown>,
  field: string,
  maxLength: number,
): boolean {
  const value = input[field];
  return value != null && (typeof value !== "string" || value.trim().length > maxLength);
}

function validOptionalEmail(value: unknown): boolean {
  const email = optionalText(value, 254);
  return email === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  const headers = responseHeaders(origin);

  if (request.method === "OPTIONS") {
    return new Response("ok", { headers });
  }
  if (origin && !allowedOrigins.has(origin)) {
    return jsonResponse({ error: "Origin is not allowed." }, 403, headers);
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405, headers);
  }
  if (!adminClient) {
    return jsonResponse({ error: "Admissions service is not configured." }, 503, headers);
  }

  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) {
    return jsonResponse({ error: "Sign in with an admissions staff account." }, 401, headers);
  }

  const { data: userResult, error: userError } = await adminClient.auth.getUser(tokenMatch[1]);
  if (userError || !userResult.user) {
    return jsonResponse({ error: "Your session is invalid or expired." }, 401, headers);
  }

  let body: Record<string, unknown>;
  try {
    const parsedBody: unknown = await request.json();
    if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
      return jsonResponse({ error: "Request body must be a JSON object." }, 400, headers);
    }
    body = parsedBody as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON." }, 400, headers);
  }

  if (body.action === "change_temporary_password") {
    const password = typeof body.password === "string" ? body.password : "";
    if (password.length < 12 || password.length > 128) {
      return jsonResponse({ error: "Choose a password with at least 12 characters." }, 400, headers);
    }
    if (userResult.user.app_metadata?.must_change_password !== true) {
      return jsonResponse({ error: "This account does not require a temporary password change." }, 409, headers);
    }

    const { error } = await adminClient.auth.admin.updateUserById(userResult.user.id, {
      password,
      app_metadata: {
        ...userResult.user.app_metadata,
        must_change_password: false,
      },
    });
    if (error) {
      console.error("Could not change temporary student password", error.status);
      return jsonResponse({ error: "The password could not be changed. Please try again." }, 500, headers);
    }
    return jsonResponse({ password_changed: true }, 200, headers);
  }

  const { data: staff, error: staffError } = await adminClient
    .from("admissions_staff")
    .select("role, is_active")
    .eq("user_id", userResult.user.id)
    .maybeSingle();
  if (staffError) {
    console.error("Could not verify admissions staff access", staffError.code);
    return jsonResponse({ error: "Could not verify admissions staff access." }, 503, headers);
  }
  if (!staff || !staff.is_active) {
    return jsonResponse({ error: "This account is not authorized for admissions." }, 403, headers);
  }

  if (body.action === "create_application") {
    const application = body.application;
    if (!application || typeof application !== "object" || Array.isArray(application)) {
      return jsonResponse({ error: "Application details are required." }, 400, headers);
    }

    const input = application as Record<string, unknown>;
    const applicantName = optionalText(input.applicant_name, 200);
    const programmeChoice = optionalText(input.programme_choice, 160);
    if (!applicantName || applicantName.length < 2) {
      return jsonResponse({ error: "Enter the applicant's name." }, 400, headers);
    }
    if (!isValidDate(input.date_of_birth) || input.date_of_birth > new Date().toISOString().slice(0, 10)) {
      return jsonResponse({ error: "Enter a valid date of birth." }, 400, headers);
    }
    if (!programmeChoice) {
      return jsonResponse({ error: "Enter the programme applied for." }, 400, headers);
    }

    const textLimits: Record<string, number> = {
      applicant_name: 200,
      gender: 80,
      applicant_phone: 40,
      applicant_email: 254,
      home_address: 500,
      guardian_name: 200,
      guardian_phone: 40,
      guardian_email: 254,
      previous_school: 200,
      academic_results: 5000,
    };
    if (Object.entries(textLimits).some(([field, maxLength]) =>
      invalidTextField(input, field, maxLength)
    )) {
      return jsonResponse({ error: "One or more application fields are too long or invalid." }, 400, headers);
    }
    if (!validOptionalEmail(input.applicant_email) || !validOptionalEmail(input.guardian_email)) {
      return jsonResponse({ error: "Enter a valid applicant or guardian email address." }, 400, headers);
    }

    const resultsText = optionalText(input.academic_results, 5000);
    const { data: applicationId, error } = await adminClient.rpc(
      "create_staff_admission_application",
      {
        p_actor_user_id: userResult.user.id,
        p_applicant_name: applicantName,
        p_date_of_birth: input.date_of_birth,
        p_gender: optionalText(input.gender, 80),
        p_applicant_phone: optionalText(input.applicant_phone, 40),
        p_applicant_email: optionalText(input.applicant_email, 254),
        p_home_address: optionalText(input.home_address, 500),
        p_guardian_name: optionalText(input.guardian_name, 200),
        p_guardian_phone: optionalText(input.guardian_phone, 40),
        p_guardian_email: optionalText(input.guardian_email, 254),
        p_previous_school: optionalText(input.previous_school, 200),
        p_programme_choice: programmeChoice,
        p_academic_results: resultsText ? { notes: resultsText } : {},
      },
    );
    if (error) {
      console.error("Could not create an admissions application", error.code);
      return jsonResponse({ error: "The application could not be saved." }, 500, headers);
    }
    return jsonResponse({ application_id: applicationId }, 201, headers);
  }

  if (body.action === "assign_student_id") {
    const applicationId = typeof body.application_id === "string" ? body.application_id : "";
    const admissionYear = Number(body.admission_year);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)) {
      return jsonResponse({ error: "A valid application ID is required." }, 400, headers);
    }
    if (!Number.isInteger(admissionYear) || admissionYear < 2000 || admissionYear > 9999) {
      return jsonResponse({ error: "Enter a valid admission year." }, 400, headers);
    }

    const { data: studentId, error } = await adminClient.rpc(
      "allocate_student_id_for_application",
      {
        p_actor_user_id: userResult.user.id,
        p_application_id: applicationId,
        p_admission_year: admissionYear,
      },
    );
    if (error) {
      console.error("Could not assign Student ID", error.code);
      const statusCode = error.code === "P0002" ? 404 : error.code === "22023" || error.code === "22003" ? 409 : 500;
      return jsonResponse({
        error: statusCode === 404
          ? "The application was not found."
          : statusCode === 409
          ? "A Student ID cannot be assigned for this application or year."
          : "Student ID could not be assigned.",
      }, statusCode, headers);
    }
    return jsonResponse({ student_id: studentId }, 200, headers);
  }

  if (body.action === "enroll_student") {
    const applicationId = typeof body.application_id === "string" ? body.application_id : "";
    const admissionYear = Number(body.admission_year);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)) {
      return jsonResponse({ error: "A valid application ID is required." }, 400, headers);
    }
    if (!Number.isInteger(admissionYear) || admissionYear < 2000 || admissionYear > 9999) {
      return jsonResponse({ error: "Enter a valid admission year." }, 400, headers);
    }

    const { data: application, error: applicationError } = await adminClient
      .from("admission_applications")
      .select("id, applicant_name, applicant_email, guardian_email, status, student_id, student_user_id")
      .eq("id", applicationId)
      .maybeSingle();
    if (applicationError) {
      console.error("Could not load application for enrollment", applicationError.code);
      return jsonResponse({ error: "The application could not be loaded for enrollment." }, 500, headers);
    }
    if (!application) {
      return jsonResponse({ error: "The application was not found." }, 404, headers);
    }
    if (application.status !== "accepted") {
      return jsonResponse({ error: "Only accepted applications can be enrolled." }, 409, headers);
    }
    if (application.student_user_id) {
      return jsonResponse({ error: "This application already has a student account." }, 409, headers);
    }

    const { data: studentId, error: allocationError } = await adminClient.rpc(
      "allocate_student_id_for_application",
      {
        p_actor_user_id: userResult.user.id,
        p_application_id: applicationId,
        p_admission_year: admissionYear,
      },
    );
    if (allocationError) {
      console.error("Could not allocate Student ID for enrollment", allocationError.code);
      const statusCode = allocationError.code === "P0002" ? 404 : allocationError.code === "22023" || allocationError.code === "22003" ? 409 : 500;
      return jsonResponse({
        error: statusCode === 404
          ? "The application was not found."
          : statusCode === 409
          ? "A Student ID cannot be assigned for this application or year."
          : "Student ID could not be assigned.",
      }, statusCode, headers);
    }

    const passwordBytes = crypto.getRandomValues(new Uint8Array(32));
    const temporaryPassword = btoa(String.fromCharCode(...passwordBytes))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    const loginEmail = `${String(studentId).toLowerCase()}@students.anlo.invalid`;
    const { data: createdUser, error: createUserError } = await adminClient.auth.admin.createUser({
      email: loginEmail,
      password: temporaryPassword,
      email_confirm: true,
      app_metadata: { must_change_password: true },
      user_metadata: { full_name: application.applicant_name },
    });
    if (createUserError || !createdUser.user) {
      console.error("Could not create the student Auth account", createUserError?.status);
      return jsonResponse({
        error: "Student ID was assigned, but the login could not be created. Contact the portal administrator before retrying.",
      }, 500, headers);
    }

    const { data: enrolledApplication, error: enrollmentError } = await adminClient.rpc(
      "complete_admission_enrollment",
      {
        p_actor_user_id: userResult.user.id,
        p_application_id: applicationId,
        p_student_user_id: createdUser.user.id,
      },
    );
    if (enrollmentError) {
      console.error("Could not complete student enrollment", enrollmentError.code);
      const { error: deleteUserError } = await adminClient.auth.admin.deleteUser(createdUser.user.id);
      if (deleteUserError) {
        console.error("Could not clean up incomplete student Auth account", deleteUserError.status);
      }
      const statusCode = enrollmentError.code === "P0002" ? 404 : enrollmentError.code === "22023" || enrollmentError.code === "23505" ? 409 : 500;
      return jsonResponse({
        error: statusCode === 404
          ? "The application was not found."
          : statusCode === 409
          ? "The application could not be enrolled in its current state."
          : "Student enrollment failed. No login credentials were issued.",
      }, statusCode, headers);
    }
    return jsonResponse({
      student_id: studentId,
      temporary_password: temporaryPassword,
      application: enrolledApplication,
    }, 201, headers);
  }

  if (body.action === "set_status") {
    const applicationId = typeof body.application_id === "string" ? body.application_id : "";
    const status = typeof body.status === "string" ? body.status : "";
    const note = optionalText(body.note, 2000);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)) {
      return jsonResponse({ error: "A valid application ID is required." }, 400, headers);
    }
    if (!["under_review", "accepted", "rejected"].includes(status)) {
      return jsonResponse({ error: "Select a valid application status." }, 400, headers);
    }

    const { data: updatedApplication, error } = await adminClient.rpc(
      "set_admission_application_status",
      {
        p_actor_user_id: userResult.user.id,
        p_application_id: applicationId,
        p_new_status: status,
        p_note: note,
      },
    );
    if (error) {
      console.error("Could not update admissions application status", error.code);
      const statusCode = error.code === "P0002" ? 404 : error.code === "22023" ? 409 : 500;
      return jsonResponse({
        error: statusCode === 404
          ? "The application was not found."
          : statusCode === 409
          ? "That status change is not allowed."
          : "The application status could not be updated.",
      }, statusCode, headers);
    }
    return jsonResponse({ application: updatedApplication }, 200, headers);
  }

  return jsonResponse({ error: "Unsupported admissions action." }, 400, headers);
});
