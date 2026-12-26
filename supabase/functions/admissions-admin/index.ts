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

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    .test(value);
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

// One-time student passwords are kept recoverable for the Admin access notice as
// AES-256-GCM ciphertext using a key derived from the service-role key. The
// browser never receives this key, and Auth remains the password authority.
async function studentCredentialKey(userId: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`ati-student-access:${serviceRoleKey || ""}:${userId}`),
  );
  return await crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptStudentPassword(userId: string, password: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await studentCredentialKey(userId);
  const cipher = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, key, new TextEncoder().encode(password),
  ));
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv, 0);
  combined.set(cipher, iv.length);
  return base64Url(combined);
}

async function decryptStudentPassword(userId: string, blob: string): Promise<string> {
  const padded = blob.replace(/-/g, "+").replace(/_/g, "/");
  const raw = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
  const iv = raw.slice(0, 12);
  const cipher = raw.slice(12);
  const key = await studentCredentialKey(userId);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher);
  return new TextDecoder().decode(plain);
}

async function saveStudentAccessCredential(input: {
  userId: string;
  studentId: string;
  password: string;
  issuedBy?: string | null;
}) {
  const encryptedPassword = await encryptStudentPassword(input.userId, input.password);
  const now = new Date().toISOString();
  const { error } = await adminClient!.from("student_access_credentials").upsert({
    user_id: input.userId,
    student_id: input.studentId,
    login_email: `${String(input.studentId).toLowerCase()}@students.anlo.invalid`,
    encrypted_password: encryptedPassword,
    issued_by: input.issuedBy || null,
    issued_at: now,
    updated_at: now,
  }, { onConflict: "user_id" });
  if (error) console.error("saveStudentAccessCredential", error.message);
}

function cleanFilename(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\\/]+/g, "_").replace(/[\u0000-\u001f]/g, "").trim()
    .slice(0, 255);
}

const PUBLIC_ACTIONS = new Set([
  "submit_public_application",
  "prepare_public_document_upload",
  "finalize_public_document",
]);
const DOCUMENT_BUCKET = "admission-documents";
const DOCUMENT_TYPES = new Map([
  ["application/pdf", "pdf"],
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
]);
const MAX_DOCUMENT_BYTES = 10485760;
const MAX_DOCUMENTS_PER_APPLICATION = 6;
const UPLOAD_TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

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

  const action = typeof body.action === "string" ? body.action : "";

  // Public intake actions are intentionally unauthenticated. They only expose
  // validated inserts and short-lived, application-scoped upload URLs.
  if (PUBLIC_ACTIONS.has(action)) {
    if (action === "submit_public_application") {
      const application = body.application;
      if (!application || typeof application !== "object" || Array.isArray(application)) {
        return jsonResponse({ error: "Application details are required." }, 400, headers);
      }

      const input = application as Record<string, unknown>;
      // Honeypot: real applicants never see this field.
      if (typeof input.website === "string" && input.website.trim()) {
        return jsonResponse({ error: "The application could not be submitted." }, 400, headers);
      }

      const applicantName = optionalText(input.applicant_name, 200);
      const programmeChoice = optionalText(input.programme_choice, 160);
      const dateOfBirth = input.date_of_birth;
      const applicantEmail = optionalText(input.applicant_email, 254);
      const applicantPhone = optionalText(input.applicant_phone, 40);
      const today = new Date().toISOString().slice(0, 10);

      if (!applicantName || applicantName.length < 2) {
        return jsonResponse({ error: "Enter the applicant's full name." }, 400, headers);
      }
      if (!isValidDate(dateOfBirth) || dateOfBirth > today) {
        return jsonResponse({ error: "Enter a valid date of birth." }, 400, headers);
      }
      if (!programmeChoice) {
        return jsonResponse({ error: "Enter the programme applied for." }, 400, headers);
      }
      if (!applicantEmail && !applicantPhone) {
        return jsonResponse({ error: "Provide an applicant email address or phone number." }, 400, headers);
      }

      const textLimits: Record<string, number> = {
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
        return jsonResponse({ error: "One or more fields are too long or invalid." }, 400, headers);
      }
      if (!validOptionalEmail(input.applicant_email) || !validOptionalEmail(input.guardian_email)) {
        return jsonResponse({ error: "Enter a valid applicant or guardian email address." }, 400, headers);
      }

      const resultsText = optionalText(input.academic_results, 5000);
      const uploadToken = base64Url(crypto.getRandomValues(new Uint8Array(32)));
      const tokenHash = await sha256Hex(uploadToken);
      const tokenExpiresAt = new Date(Date.now() + UPLOAD_TOKEN_TTL_MS).toISOString();
      const { data: applicationId, error } = await adminClient.rpc(
        "create_public_admission_application",
        {
          p_applicant_name: applicantName,
          p_date_of_birth: dateOfBirth,
          p_gender: optionalText(input.gender, 80),
          p_applicant_phone: applicantPhone,
          p_applicant_email: applicantEmail,
          p_home_address: optionalText(input.home_address, 500),
          p_guardian_name: optionalText(input.guardian_name, 200),
          p_guardian_phone: optionalText(input.guardian_phone, 40),
          p_guardian_email: optionalText(input.guardian_email, 254),
          p_previous_school: optionalText(input.previous_school, 200),
          p_programme_choice: programmeChoice,
          p_academic_results: resultsText ? { notes: resultsText } : {},
          p_token_hash: tokenHash,
          p_token_expires_at: tokenExpiresAt,
        },
      );
      if (error) {
        console.error("Could not create a public admissions application", error.code);
        return jsonResponse({
          error: "The application could not be submitted. Please try again.",
        }, 500, headers);
      }
      return jsonResponse({
        application_id: applicationId,
        upload_token: uploadToken,
        upload_expires_at: tokenExpiresAt,
      }, 201, headers);
    }

    if (action === "prepare_public_document_upload") {
      const uploadToken = typeof body.upload_token === "string" ? body.upload_token.trim() : "";
      const safeFilename = cleanFilename(body.filename);
      const contentType = typeof body.content_type === "string"
        ? body.content_type.trim().toLowerCase()
        : "";
      const sizeBytes = Number(body.size_bytes);
      const extension = DOCUMENT_TYPES.get(contentType);

      if (uploadToken.length < 20 || !safeFilename) {
        return jsonResponse({ error: "A document name and upload session are required." }, 400, headers);
      }
      if (!extension) {
        return jsonResponse({ error: "Only PDF, JPEG and PNG documents can be uploaded." }, 400, headers);
      }
      if (!Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_DOCUMENT_BYTES) {
        return jsonResponse({ error: "Each document must be 10 MB or smaller." }, 400, headers);
      }

      const tokenHash = await sha256Hex(uploadToken);
      const { data: tokenRow, error: tokenError } = await adminClient
        .from("admission_public_upload_tokens")
        .select("application_id, expires_at")
        .eq("token_hash", tokenHash)
        .maybeSingle();
      if (tokenError) {
        console.error("Could not verify upload session", tokenError.code);
        return jsonResponse({ error: "The upload session could not be verified." }, 503, headers);
      }
      if (!tokenRow || new Date(tokenRow.expires_at).getTime() < Date.now()) {
        return jsonResponse({
          error: "Your upload session has expired. Refresh the page and submit the application again.",
        }, 403, headers);
      }

      const { count, error: countError } = await adminClient
        .from("admission_application_documents")
        .select("id", { count: "exact", head: true })
        .eq("application_id", tokenRow.application_id);
      if (countError) {
        console.error("Could not count uploaded documents", countError.code);
        return jsonResponse({ error: "The upload session could not be verified." }, 503, headers);
      }
      if ((count || 0) >= MAX_DOCUMENTS_PER_APPLICATION) {
        return jsonResponse({ error: "You can upload up to 6 documents." }, 409, headers);
      }

      const objectPath = `${tokenRow.application_id}/${crypto.randomUUID()}.${extension}`;
      const { data: signed, error: signedError } = await adminClient.storage
        .from(DOCUMENT_BUCKET)
        .createSignedUploadUrl(objectPath);
      if (signedError || !signed) {
        console.error("Could not create a document upload URL", signedError?.message);
        return jsonResponse({ error: "The document upload could not be prepared." }, 503, headers);
      }
      return jsonResponse({
        object_path: objectPath,
        upload_token: signed.token,
      }, 200, headers);
    }

    if (action === "finalize_public_document") {
      const uploadToken = typeof body.upload_token === "string" ? body.upload_token.trim() : "";
      const objectPath = typeof body.object_path === "string" ? body.object_path : "";
      const safeFilename = cleanFilename(body.original_filename);
      const contentType = typeof body.content_type === "string"
        ? body.content_type.trim().toLowerCase()
        : "";
      if (uploadToken.length < 20 || !objectPath || !safeFilename || !DOCUMENT_TYPES.has(contentType)) {
        return jsonResponse({ error: "Document details are incomplete." }, 400, headers);
      }

      const tokenHash = await sha256Hex(uploadToken);
      const { data: tokenRow, error: tokenError } = await adminClient
        .from("admission_public_upload_tokens")
        .select("application_id, expires_at")
        .eq("token_hash", tokenHash)
        .maybeSingle();
      if (tokenError) {
        console.error("Could not verify upload session", tokenError.code);
        return jsonResponse({ error: "The upload session could not be verified." }, 503, headers);
      }
      if (!tokenRow || new Date(tokenRow.expires_at).getTime() < Date.now()) {
        return jsonResponse({ error: "Your upload session has expired." }, 403, headers);
      }

      const segments = objectPath.split("/");
      const folderName = segments[0] || "";
      const objectName = segments[1] || "";
      if (
        segments.length !== 2 ||
        folderName !== tokenRow.application_id ||
        !/^[0-9a-f-]{36}\.(pdf|jpg|png)$/i.test(objectName)
      ) {
        return jsonResponse({ error: "The document path is not valid." }, 400, headers);
      }

      const { data: objects, error: listError } = await adminClient.storage
        .from(DOCUMENT_BUCKET)
        .list(folderName, { search: objectName, limit: 20 });
      if (listError) {
        console.error("Could not verify uploaded document", listError.message);
        return jsonResponse({ error: "The uploaded document could not be verified." }, 503, headers);
      }
      const stored = (objects || []).find((object) => object.name === objectName);
      if (!stored) {
        return jsonResponse({ error: "The uploaded document could not be found." }, 409, headers);
      }
      const storedSize = Number(stored.metadata?.size);
      if (!Number.isFinite(storedSize) || storedSize < 1 || storedSize > MAX_DOCUMENT_BYTES) {
        await adminClient.storage.from(DOCUMENT_BUCKET).remove([objectPath]);
        return jsonResponse({ error: "The uploaded document is empty or too large." }, 400, headers);
      }

      const { data: documentRow, error: documentError } = await adminClient
        .from("admission_application_documents")
        .upsert({
          application_id: tokenRow.application_id,
          object_path: objectPath,
          original_filename: safeFilename,
          content_type: contentType,
          size_bytes: Math.round(storedSize),
        }, { onConflict: "object_path" })
        .select("id")
        .single();
      if (documentError) {
        console.error("Could not save document metadata", documentError.code);
        return jsonResponse({ error: "The document could not be saved." }, 500, headers);
      }
      return jsonResponse({
        document_id: documentRow.id,
        object_path: objectPath,
      }, 201, headers);
    }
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

  if (action === "change_temporary_password" || action === "change_password") {
    const password = typeof body.password === "string" ? body.password : "";
    if (password.length < 8 || password.length > 128) {
      return jsonResponse({ error: "Choose a password with at least 8 characters." }, 400, headers);
    }

    const { error } = await adminClient.auth.admin.updateUserById(userResult.user.id, {
      password,
      app_metadata: {
        ...userResult.user.app_metadata,
        must_change_password: false,
      },
    });
    if (error) {
      console.error("Could not change student password", error.status);
      return jsonResponse({ error: "The password could not be changed. Please try again." }, 500, headers);
    }
    // The student now controls their own password; retire the one-time notice copy.
    await adminClient.from("student_access_credentials")
      .delete().eq("user_id", userResult.user.id);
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

  if (body.action === "admin_update_application") {
    const applicationId = typeof body.application_id === "string" ? body.application_id : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)) {
      return jsonResponse({ error: "A valid application ID is required." }, 400, headers);
    }
    const applicantName = typeof body.applicant_name === "string" ? body.applicant_name.trim() : "";
    const programmeChoice = typeof body.programme_choice === "string" ? body.programme_choice.trim() : "";
    const dob = typeof body.date_of_birth === "string" ? body.date_of_birth : "";
    if (applicantName.length < 2) return jsonResponse({ error: "Enter the applicant's name." }, 400, headers);
    if (!isValidDate(dob) || dob > new Date().toISOString().slice(0, 10)) return jsonResponse({ error: "Enter a valid date of birth." }, 400, headers);
    if (!programmeChoice) return jsonResponse({ error: "Enter the programme applied for." }, 400, headers);
    const houseIn = typeof body.house === "string" ? body.house.trim() : "";
    const validHouses = ["Axorlu", "Gbordzor", "Wenya", "Tamakloe"];
    if (houseIn && !validHouses.includes(houseIn)) return jsonResponse({ error: "Select a valid house." }, 400, headers);
    const gender = typeof body.gender === "string" ? body.gender.trim().slice(0, 80) : "";
    const applicantPhone = typeof body.applicant_phone === "string" ? body.applicant_phone.trim().slice(0, 40) : "";
    const applicantEmail = typeof body.applicant_email === "string" ? body.applicant_email.trim().slice(0, 254) : "";
    const homeAddress = typeof body.home_address === "string" ? body.home_address.trim().slice(0, 500) : "";
    const guardianName = typeof body.guardian_name === "string" ? body.guardian_name.trim().slice(0, 200) : "";
    const guardianPhone = typeof body.guardian_phone === "string" ? body.guardian_phone.trim().slice(0, 40) : "";
    const guardianEmail = typeof body.guardian_email === "string" ? body.guardian_email.trim().slice(0, 254) : "";
    const previousSchool = typeof body.previous_school === "string" ? body.previous_school.trim().slice(0, 200) : "";
    const academicResultsNotes = typeof body.academic_results_notes === "string" ? body.academic_results_notes.trim().slice(0, 5000) : "";
    const admissionYearRaw = body.admission_year;
    let admissionYearNum: number | null = null;
    if (admissionYearRaw !== undefined && admissionYearRaw !== null && admissionYearRaw !== "") {
      const n = Number(admissionYearRaw);
      if (!Number.isInteger(n) || n < 2000 || n > 9999) return jsonResponse({ error: "Enter a valid admission year." }, 400, headers);
      admissionYearNum = n;
    }
    if (applicantEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(applicantEmail)) return jsonResponse({ error: "Enter a valid applicant email address." }, 400, headers);
    if (guardianEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardianEmail)) return jsonResponse({ error: "Enter a valid guardian email address." }, 400, headers);

    const { data: updated, error } = await adminClient.rpc("admin_update_admission_application", {
      p_actor_user_id: userResult.user.id,
      p_application_id: applicationId,
      p_applicant_name: applicantName,
      p_date_of_birth: dob,
      p_gender: gender || null,
      p_applicant_phone: applicantPhone || null,
      p_applicant_email: applicantEmail || null,
      p_home_address: homeAddress || null,
      p_guardian_name: guardianName || null,
      p_guardian_phone: guardianPhone || null,
      p_guardian_email: guardianEmail || null,
      p_previous_school: previousSchool || null,
      p_programme_choice: programmeChoice,
      p_academic_results: academicResultsNotes ? { notes: academicResultsNotes } : {},
      p_house: houseIn || null,
      p_admission_year: admissionYearNum,
    });
    if (error) {
      console.error("Could not update application", error.code, error.message);
      const msg = error && error.message ? error.message : "The application could not be updated.";
      return jsonResponse({ error: msg }, 400, headers);
    }
    return jsonResponse({ application: updated }, 200, headers);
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
    const houseIn = optionalText(input.house, 20);
    const validHouses = ["Axorlu", "Gbordzor", "Wenya", "Tamakloe"];
    if (houseIn && !validHouses.includes(houseIn)) {
      return jsonResponse({ error: "Select a valid house." }, 400, headers);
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
        p_house: houseIn || null,
      },
    );
    if (error) {
      console.error("Could not create an admissions application", error.code);
      return jsonResponse({ error: "The application could not be saved." }, 500, headers);
    }
    return jsonResponse({ application_id: applicationId }, 201, headers);
  }

  if (body.action === "quick_enroll_student") {
    const applicantName = typeof body.applicant_name === "string" ? body.applicant_name.trim() : "";
    const programmeChoice = typeof body.programme_choice === "string" ? body.programme_choice.trim() : "";
    const applicantEmail = typeof body.applicant_email === "string" ? body.applicant_email.trim() : "";
    const applicantPhone = typeof body.applicant_phone === "string" ? body.applicant_phone.trim() : "";
    const house = typeof body.house === "string" ? body.house.trim() : "";
    const validHouses = ["Axorlu", "Gbordzor", "Wenya", "Tamakloe"];
    if (applicantName.length < 2) {
      return jsonResponse({ error: "Enter the student’s full name (at least 2 characters)." }, 400, headers);
    }
    if (!programmeChoice) {
      return jsonResponse({ error: "Enter the programme." }, 400, headers);
    }
    if (house && !validHouses.includes(house)) {
      return jsonResponse({ error: "Select a valid house." }, 400, headers);
    }
    const admissionYear = new Date().getFullYear();
    const { data: inserted, error: insertError } = await adminClient
      .from("admission_applications")
      .insert({
        applicant_name: applicantName,
        date_of_birth: "2000-01-01",
        gender: null,
        applicant_phone: applicantPhone || null,
        applicant_email: applicantEmail || null,
        home_address: null,
        guardian_name: null,
        guardian_phone: null,
        guardian_email: null,
        previous_school: null,
        programme_choice: programmeChoice,
        academic_results: { notes: "Quick enroll" },
        source: "staff",
        status: "accepted",
        admission_year: admissionYear,
        created_by: userResult.user.id,
        reviewed_by: userResult.user.id,
      })
      .select("id")
      .single();
    if (insertError || !inserted) {
      console.error("Could not create quick enrollment record", insertError?.code);
      return jsonResponse({ error: "The student record could not be created." }, 500, headers);
    }
    const applicationId = inserted.id;
    const { data: studentId, error: allocationError } = await adminClient.rpc("allocate_student_id_for_application", {
      p_actor_user_id: userResult.user.id,
      p_application_id: applicationId,
      p_admission_year: admissionYear,
    });
    if (allocationError) {
      console.error("Could not allocate Student ID for quick enrollment", allocationError.code);
      await adminClient.from("admission_applications").delete().eq("id", applicationId);
      return jsonResponse({ error: "Student ID could not be assigned. Please try again." }, 500, headers);
    }
    const passwordAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    const passwordBytes = crypto.getRandomValues(new Uint8Array(10));
    const temporaryPassword = Array.from(passwordBytes, (b) => passwordAlphabet[b % passwordAlphabet.length]).join("");
    const loginEmail = `${String(studentId).toLowerCase()}@students.anlo.invalid`;
    const { data: createdUser, error: createUserError } = await adminClient.auth.admin.createUser({
      email: loginEmail,
      password: temporaryPassword,
      email_confirm: true,
      app_metadata: { must_change_password: false },
      user_metadata: { full_name: applicantName },
    });
    if (createUserError || !createdUser.user) {
      console.error("Could not create the student Auth account (quick)", createUserError?.status);
      await adminClient.from("admission_applications").delete().eq("id", applicationId);
      return jsonResponse({ error: "Login could not be created. No record was kept." }, 500, headers);
    }
    const { data: enrolledApplication, error: enrollmentError } = await adminClient.rpc("complete_admission_enrollment", {
      p_actor_user_id: userResult.user.id,
      p_application_id: applicationId,
      p_student_user_id: createdUser.user.id,
      p_house: house || null,
    });
    if (enrollmentError) {
      console.error("Could not complete quick enrollment", enrollmentError.code);
      await adminClient.auth.admin.deleteUser(createdUser.user.id);
      await adminClient.from("admission_applications").delete().eq("id", applicationId);
      return jsonResponse({ error: "Enrollment failed. No account was created." }, 500, headers);
    }
    await saveStudentAccessCredential({
      userId: createdUser.user.id,
      studentId: String(studentId),
      password: temporaryPassword,
      issuedBy: userResult.user.id,
    });
    return jsonResponse({
      student_id: studentId,
      temporary_password: temporaryPassword,
      application: enrolledApplication,
    }, 201, headers);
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
    let house = typeof body.house === "string" ? body.house.trim() : "";
    const validHouses = ["Axorlu", "Gbordzor", "Wenya", "Tamakloe"];
    if (house && !validHouses.includes(house)) {
      return jsonResponse({ error: "Select a valid house (Axorlu, Gbordzor, Wenya, or Tamakloe)." }, 400, headers);
    }
    if (!house && application && (application as any).house) {
      house = String((application as any).house);
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)) {
      return jsonResponse({ error: "A valid application ID is required." }, 400, headers);
    }
    if (!Number.isInteger(admissionYear) || admissionYear < 2000 || admissionYear > 9999) {
      return jsonResponse({ error: "Enter a valid admission year." }, 400, headers);
    }

    const { data: application, error: applicationError } = await adminClient
      .from("admission_applications")
      .select("id, applicant_name, applicant_email, guardian_name, guardian_phone, guardian_email, status, student_id, student_user_id, house")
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

    const passwordAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    const passwordBytes = crypto.getRandomValues(new Uint8Array(10));
    const temporaryPassword = Array.from(passwordBytes, (b) => passwordAlphabet[b % passwordAlphabet.length]).join("");
    const loginEmail = `${String(studentId).toLowerCase()}@students.anlo.invalid`;
    const { data: createdUser, error: createUserError } = await adminClient.auth.admin.createUser({
      email: loginEmail,
      password: temporaryPassword,
      email_confirm: true,
      app_metadata: { must_change_password: false },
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
        p_house: house || null,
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
    await saveStudentAccessCredential({
      userId: createdUser.user.id,
      studentId: String(studentId),
      password: temporaryPassword,
      issuedBy: userResult.user.id,
    });
    const parentAccess = await issueParentAccess({
      studentUserId: createdUser.user.id,
      studentId: String(studentId),
      studentName: String(application.applicant_name || "").trim(),
      guardianName: application.guardian_name,
      guardianEmail: application.guardian_email,
      guardianPhone: application.guardian_phone,
    });
    return jsonResponse({
      student_id: studentId,
      temporary_password: temporaryPassword,
      application: enrolledApplication,
      parent_access: parentAccess,
    }, 201, headers);
  }

  if (body.action === "issue_parent_credentials") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const studentUserId = typeof body.student_user_id === "string" ? body.student_user_id.trim() : "";
    if (!isUuid(studentUserId)) return jsonResponse({ error: "Select a valid enrolled student." }, 400, headers);
    const overrideEmail = optionalText(body.guardian_email, 254);
    if (overrideEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(overrideEmail)) return jsonResponse({ error: "Enter a valid guardian email." }, 400, headers);
    const { data: student } = await adminClient.from("student_profiles")
      .select("user_id, full_name, student_id, guardian_name, guardian_phone").eq("user_id", studentUserId).is("deleted_at", null).maybeSingle();
    if (!student) return jsonResponse({ error: "Enrolled student was not found." }, 404, headers);
    let guardianEmail = overrideEmail || null;
    let guardianName = student.guardian_name || null;
    let guardianPhone = student.guardian_phone || null;
    if (!guardianEmail || !guardianName || !guardianPhone) {
      const { data: app } = await adminClient.from("admission_applications")
        .select("guardian_name, guardian_phone, guardian_email").eq("student_user_id", studentUserId).order("created_at", { ascending: false }).limit(1).maybeSingle();
      guardianEmail = guardianEmail || app?.guardian_email || null;
      guardianName = guardianName || app?.guardian_name || null;
      guardianPhone = guardianPhone || app?.guardian_phone || null;
    }
    const parentAccess = await issueParentAccess({
      studentUserId: student.user_id,
      studentId: String(student.student_id || ""),
      studentName: String(student.full_name || "Student"),
      guardianName,
      guardianEmail,
      guardianPhone,
    });
    if (!parentAccess.issued) return jsonResponse({ error: parentAccess.reason || "Could not issue parent access." }, 400, headers);
    return jsonResponse({ ok: true, parent_access: parentAccess }, 200, headers);
  }

  // Reissue the student's one-time login password for an on-screen access notice.
  // Passwords are hashed by Supabase Auth; the new plaintext password is returned once.
  if (body.action === "issue_student_credentials") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const studentUserId = typeof body.student_user_id === "string" ? body.student_user_id.trim() : "";
    if (!isUuid(studentUserId)) return jsonResponse({ error: "Select a valid enrolled student." }, 400, headers);
    const { data: student } = await adminClient.from("student_profiles")
      .select("user_id, full_name, student_id").eq("user_id", studentUserId).is("deleted_at", null).maybeSingle();
    if (!student) return jsonResponse({ error: "Enrolled student was not found." }, 404, headers);

    const forceNew = body.reset === true;
    const { data: stored } = await adminClient.from("student_access_credentials")
      .select("encrypted_password").eq("user_id", student.user_id).maybeSingle();

    let password = "";
    let reissued = false;
    if (stored?.encrypted_password && !forceNew) {
      // Reopen the original one-time notice (e.g. admin closed the dialog by mistake).
      try {
        password = await decryptStudentPassword(student.user_id, stored.encrypted_password);
      } catch (err) {
        console.error("issue_student_credentials decrypt", (err as Error)?.message);
      }
    }
    if (!password) {
      const passwordAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
      password = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => passwordAlphabet[b % passwordAlphabet.length]).join("");
      const { error: updateError } = await adminClient.auth.admin.updateUserById(student.user_id, { password });
      if (updateError) {
        console.error("issue_student_credentials", updateError.message);
        return jsonResponse({ error: "Student login could not be reset. Contact the portal administrator." }, 500, headers);
      }
      await saveStudentAccessCredential({
        userId: student.user_id,
        studentId: String(student.student_id),
        password,
        issuedBy: userResult.user.id,
      });
      reissued = true;
      await notify({
        recipient_role: "admin",
        event_type: "student_credentials_issued",
        title: "Student access issued",
        body: `A new student login password for ${student.full_name} (${student.student_id}) was issued.`,
        link_view: "applications",
        related_entity_type: "student_profiles",
        related_entity_id: student.user_id,
      });
    }
    return jsonResponse({
      ok: true,
      student_access: {
        student_user_id: student.user_id,
        full_name: student.full_name,
        student_id: student.student_id,
        login_email: `${String(student.student_id).toLowerCase()}@students.anlo.invalid`,
        password,
        login_url: "https://theodoreweto.github.io/student-portal/",
        reissued,
      },
    }, 200, headers);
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



  if (body.action === "remove_student") {
    const userId = typeof body.user_id === "string" ? body.user_id.trim() : "";
    if (!isUuid(userId)) {
      return jsonResponse({ error: "A valid student account ID is required." }, 400, headers);
    }
    const { data: profileRow } = await adminClient
      .from("student_profiles").select("*").eq("user_id", userId).maybeSingle();
    const { error: banError } = await adminClient.auth.admin.updateUserById(userId, {
      ban_duration: "876000h",
    });
    if (banError) {
      console.error("Could not disable student account", banError.status);
      return jsonResponse({ error: "Student could not be removed. Please try again." }, 500, headers);
    }
    const { error: profileError } = await adminClient
      .from("student_profiles")
      .update({
        deleted_at: new Date().toISOString(),
        deleted_by: userResult.user.id,
      })
      .eq("user_id", userId)
      .is("deleted_at", null);
    if (profileError) {
      console.error("Could not mark student as removed", profileError.code);
      return jsonResponse({ error: "Student could not be removed. Please try again." }, 500, headers);
    }
    if (profileRow) {
      await adminClient.from("recycle_bin_items").upsert({
        entity_type: "student_profiles",
        entity_id: userId,
        display_label: String(profileRow.full_name || profileRow.student_id || userId),
        scope_department: profileRow.department || profileRow.programme || null,
        deleted_by: userResult.user.id,
        deleted_by_role: "admin",
        deleted_by_name: "Admin",
        snapshot: profileRow,
        deleted_at: new Date().toISOString(),
      }, { onConflict: "entity_type,entity_id" });
    }
    return jsonResponse({ removed: true }, 200, headers);
  }

  if (body.action === "get_student_profile") {
    const uid = typeof body.user_id === "string" ? body.user_id.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uid)) {
      return jsonResponse({ error: "A valid user ID is required." }, 400, headers);
    }
    const { data, error } = await adminClient.from("student_profiles").select("*").eq("user_id", uid).maybeSingle();
    if (error) {
      console.error("Could not load student profile", error.code);
      return jsonResponse({ error: "Student profile could not be loaded." }, 500, headers);
    }
    return jsonResponse({ profile: data }, 200, headers);
  }

  async function requireAdmin() {
    const { data: staffRow } = await adminClient.from("admissions_staff").select("role,is_active").eq("user_id", userResult.user.id).maybeSingle();
    if (!staffRow || !staffRow.is_active) return null;
    return staffRow;
  }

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

  async function notifyHods(payload: { event_type: string; title: string; body: string; link_view?: string; related_entity_type?: string; related_entity_id?: string }, department?: string | null) {
    let q = adminClient.from("hods").select("user_id, department").eq("is_active", true);
    if (department) q = q.ilike("department", department);
    const { data: hodRows } = await q;
    for (const h of (hodRows || [])) {
      await notify({
        recipient_role: "hod",
        recipient_user_id: h.user_id,
        recipient_department: h.department || null,
        ...payload,
      });
    }
  }

  async function lookupDepartmentId(name: string | null | undefined): Promise<string | null> {
    if (!name) return null;
    const { data } = await adminClient.from("departments").select("id").ilike("name", name).maybeSingle();
    return data?.id || null;
  }


  // Parent/guardian access is provisioned automatically on student enrollment approval.
  // Parents never self-register and staff never manage parent accounts; credentials are
  // returned once for a one-time notice and are never stored in plain text.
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
      return { issued: false, reason: "No guardian email on record, so parent access was not issued." };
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
        console.error("issueParentAccess update password", upErr.message);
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
        console.error("issueParentAccess createUser", cErr?.message);
        return { issued: false, reason: "Parent login could not be created. Contact the portal administrator." };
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
      console.error("issueParentAccess parent profile", pErr.message);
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
    await notify({
      recipient_role: "admin",
      event_type: "parent_credentials_issued",
      title: "Parent access issued",
      body: `Parent login for ${input.studentName} (${input.studentId}) was issued to ${email}.`,
      link_view: "applications",
      related_entity_type: "student_profiles",
      related_entity_id: input.studentUserId,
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

  if (body.action === "list_staff") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const { data: teachers, error: tErr } = await adminClient.from("teachers").select("user_id, full_name, email, phone, is_active, staff_id, department, department_id, status, created_at, deleted_at, deleted_by").order("full_name");
    if (tErr) { console.error(tErr.message); return jsonResponse({ error: "Could not load teachers." }, 500, headers); }
    let hods = null; let hErr = null;
    ({ data: hods, error: hErr } = await adminClient.from("hods").select("user_id, full_name, email, phone, department, department_id, is_active, staff_id, created_at, deleted_at, deleted_by").order("full_name"));
    if (hErr) ({ data: hods, error: hErr } = await adminClient.from("hods").select("user_id, full_name, email, phone, department, department_id, is_active, staff_id, created_at, deleted_at").order("full_name"));
    if (hErr) ({ data: hods, error: hErr } = await adminClient.from("hods").select("user_id, full_name, email, department, department_id, is_active, staff_id, created_at").order("full_name"));
    if (hErr) { console.error(hErr.message); return jsonResponse({ error: "Could not load HODs." }, 500, headers); }
    let assigns = null; let aErr = null;
    ({ data: assigns, error: aErr } = await adminClient.from("teacher_class_assignments").select("id, teacher_user_id, class_name, subject, semester_name, department, academic_year, programme, is_active").order("class_name"));
    if (aErr) {
      ({ data: assigns, error: aErr } = await adminClient.from("teacher_class_assignments").select("id, teacher_user_id, class_name, subject, semester_name, department").order("class_name"));
    }
    if (aErr) { console.error(aErr.message); return jsonResponse({ error: "Could not load assignments." }, 500, headers); }

    // DB-driven lookup options for assignment UI (no hardcoded lists).
    const { data: profiles } = await adminClient.from("student_profiles").select("form, programme, department").is("deleted_at", null).limit(1000);
    const classesSet = new Set<string>();
    const programmesSet = new Set<string>();
    const deptsSet = new Set<string>();
    for (const p of (profiles || []) as any[]) {
      if (p.form) classesSet.add(String(p.form).trim());
      if (p.programme) programmesSet.add(String(p.programme).trim());
      if (p.department) deptsSet.add(String(p.department).trim());
    }
    for (const a of (assigns || []) as any[]) {
      if (a.class_name) classesSet.add(String(a.class_name).trim());
      if (a.department) deptsSet.add(String(a.department).trim());
      if ((a as any).programme) programmesSet.add(String((a as any).programme).trim());
    }
    for (const h of (hods || []) as any[]) { if (h.department) deptsSet.add(String(h.department).trim()); }
    for (const t of (teachers || []) as any[]) { if (t.department) deptsSet.add(String(t.department).trim()); }
    try {
      const { data: deptRows } = await adminClient.from("departments").select("name,is_active").order("name");
      for (const d of (deptRows || []) as any[]) { if (d.name && d.is_active !== false) deptsSet.add(String(d.name).trim()); }
    } catch (_) {}

    const { data: semesters } = await adminClient.from("academic_semesters").select("name").limit(500);
    const semesterSet = new Set<string>();
    for (const trm of (semesters || []) as any[]) { if (trm.name) semesterSet.add(String(trm.name).trim()); }
    for (const a of (assigns || []) as any[]) { if (a.semester_name) semesterSet.add(String(a.semester_name).trim()); }

    return jsonResponse({
      teachers: teachers || [], hods: hods || [], assignments: assigns || [],
      options: {
        classes: [...classesSet].filter(Boolean).sort(),
        programmes: [...programmesSet].filter(Boolean).sort(),
        departments: [...deptsSet].filter(Boolean).sort(),
        semesters: [...semesterSet].filter(Boolean).sort(),
      }
    }, 200, headers);
  }

  if (body.action === "get_staff_profile") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const role = String(body.role || "").trim().toLowerCase();
    const uid = String(body.user_id || "").trim();
    if (role !== "hod" && role !== "teacher") return jsonResponse({ error: "A valid role (hod or teacher) is required." }, 400, headers);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uid)) return jsonResponse({ error: "A valid user_id is required." }, 400, headers);

    if (role === "hod") {
      const { data: h, error } = await adminClient.from("hods")
        .select("user_id, full_name, email, phone, department, department_id, avatar_url, is_active, created_at, updated_at, deleted_at")
        .eq("user_id", uid).maybeSingle();
      if (error) { console.error(error.message); return jsonResponse({ error: "Could not load HOD profile." }, 500, headers); }
      if (!h) return jsonResponse({ error: "HOD profile not found." }, 404, headers);
      const dept = String(h.department || "").trim().toLowerCase();
      const { data: deptClasses } = await adminClient.from("department_classes").select("id,name,status").limit(500);
      const classNames = new Set<string>();
      for (const c of (deptClasses || []) as any[]) {
        if ((h.department_id && c.department_id === h.department_id) || (dept && String(c.name || "").trim().toLowerCase() === dept)) {
          classNames.add(String(c.name || "").trim());
        }
      }
      let studentsCount = 0;
      if (classNames.size) {
        const { count } = await adminClient.from("student_profiles").select("id", { count: "exact", head: true }).in("form", [...classNames]).is("deleted_at", null);
        studentsCount = count || 0;
      }
      const { data: assignmentRows } = await adminClient.from("teacher_class_assignments")
        .select("teacher_user_id,class_name,subject,semester_name,academic_year,department,is_active").limit(2000);
      const deptAssignments = (assignmentRows || []).filter((a: any) =>
        a.is_active !== false &&
        (classNames.has(String(a.class_name || "").trim()) || (dept && String(a.department || "").trim().toLowerCase() === dept)));
      return jsonResponse({
        read_only: true, role: "hod", profile: h,
        summary: {
          department_classes: classNames.size,
          students: studentsCount,
          teachers: new Set(deptAssignments.map((a: any) => a.teacher_user_id)).size,
          assignments: deptAssignments.length,
        },
      }, 200, headers);
    }

    const { data: t, error } = await adminClient.from("teachers")
      .select("user_id, full_name, email, phone, department, department_id, avatar_url, is_active, status, approval_status, registration_source, approved_at, created_at, updated_at, deleted_at")
      .eq("user_id", uid).maybeSingle();
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not load teacher profile." }, 500, headers); }
    if (!t) return jsonResponse({ error: "Teacher profile not found." }, 404, headers);
    const { data: assignmentRows, error: aErr } = await adminClient.from("teacher_class_assignments")
      .select("id, class_name, subject, semester_name, academic_year, department, is_active")
      .eq("teacher_user_id", uid).order("class_name", { ascending: true });
    if (aErr) { console.error(aErr.message); return jsonResponse({ error: "Could not load teacher assignments." }, 500, headers); }
    const active = (assignmentRows || []).filter((a: any) => a.is_active !== false);
    return jsonResponse({
      read_only: true, role: "teacher", profile: t,
      assignments: active.map((a: any) => ({
        class_name: a.class_name, subject: a.subject, semester_name: a.semester_name || "",
        academic_year: a.academic_year || "", department: a.department || "",
      })),
    }, 200, headers);
  }

  if (body.action === "create_hod_account") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const fullName = optionalText(body.full_name, 200);
    const email = optionalText(body.email, 254)?.toLowerCase();
    const staffId = optionalText(body.staff_id, 80);
    const department = optionalText(body.department, 120);
    const programme = optionalText(body.programme, 160);
    const phone = optionalText(body.phone, 40);
    const isActive = body.is_active === false ? false : true;
    const password = typeof body.password === "string" ? body.password : "";
    if (!fullName || !email || !department) return jsonResponse({ error: "Full name, email, and department are required." }, 400, headers);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ error: "Enter a valid email address." }, 400, headers);
    if (password.length < 8) return jsonResponse({ error: "Password must be at least 8 characters." }, 400, headers);

    if (staffId) {
      const { data: dupStaff } = await adminClient.from("hods").select("user_id").eq("staff_id", staffId).maybeSingle();
      if (dupStaff) return jsonResponse({ error: "This staff identification number is already in use." }, 409, headers);
      const { data: dupTeacherStaff } = await adminClient.from("teachers").select("user_id").eq("staff_id", staffId).maybeSingle();
      if (dupTeacherStaff) return jsonResponse({ error: "This staff identification number is already in use." }, 409, headers);
    }
    const { data: dupEmail } = await adminClient.from("hods").select("user_id").ilike("email", email).maybeSingle();
    if (dupEmail) return jsonResponse({ error: "This email address is already assigned to an HOD account." }, 409, headers);
    const { data: dupDept } = await adminClient.from("hods").select("user_id, full_name").eq("is_active", true).ilike("department", department).maybeSingle();
    if (dupDept && isActive) return jsonResponse({ error: "An active HOD is already assigned to this department. Deactivate the existing assignment first." }, 409, headers);

    const { data: created, error: cErr } = await adminClient.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName, role: "hod", department, phone: phone || "" } });
    if (cErr || !created?.user) { console.error("create_hod_account auth", cErr?.message); return jsonResponse({ error: cErr?.message || "Could not create HOD account." }, 400, headers); }
    const departmentId = await lookupDepartmentId(department);
    let { error: iErr } = await adminClient.from("hods").upsert({ user_id: created.user.id, full_name: fullName, email, phone: phone || null, department, department_id: departmentId, staff_id: staffId || null, is_active: isActive, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (iErr) {
      ({ error: iErr } = await adminClient.from("hods").upsert({ user_id: created.user.id, full_name: fullName, email, department, department_id: departmentId, staff_id: staffId || null, is_active: isActive, updated_at: new Date().toISOString() }, { onConflict: "user_id" }));
    }
    if (iErr) { console.error(iErr.message); return jsonResponse({ error: "HOD auth account created but profile save failed: " + iErr.message }, 500, headers); }
    return jsonResponse({ ok: true, user_id: created.user.id }, 200, headers);
  }

  if (body.action === "create_teacher_account") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const fullName = optionalText(body.full_name, 200);
    const email = optionalText(body.email, 254)?.toLowerCase();
    const staffId = optionalText(body.staff_id, 80);
    const department = optionalText(body.department, 120);
    const phone = optionalText(body.phone, 40);
    const isActive = body.is_active === false ? false : true;
    const password = typeof body.password === "string" ? body.password : "";
    const assignments = Array.isArray(body.assignments) ? body.assignments : [];
    if (!fullName || !email) return jsonResponse({ error: "Full name and email are required." }, 400, headers);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ error: "Enter a valid email address." }, 400, headers);
    if (password.length < 8) return jsonResponse({ error: "Password must be at least 8 characters." }, 400, headers);

    if (staffId) {
      const { data: dupStaff } = await adminClient.from("teachers").select("user_id").eq("staff_id", staffId).maybeSingle();
      if (dupStaff) return jsonResponse({ error: "This staff identification number is already in use." }, 409, headers);
      const { data: dupHodStaff } = await adminClient.from("hods").select("user_id").eq("staff_id", staffId).maybeSingle();
      if (dupHodStaff) return jsonResponse({ error: "This staff identification number is already in use." }, 409, headers);
    }
    const { data: dupEmail } = await adminClient.from("teachers").select("user_id").ilike("email", email).maybeSingle();
    if (dupEmail) return jsonResponse({ error: "This email address is already assigned to a teacher account." }, 409, headers);

    const { data: created, error: cErr } = await adminClient.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName, role: "teacher", department: department || "", phone: phone || "" } });
    if (cErr || !created?.user) { console.error("create_teacher_account auth", cErr?.message); return jsonResponse({ error: cErr?.message || "Could not create teacher account." }, 400, headers); }
    const { error: iErr } = await adminClient.from("teachers").upsert({ user_id: created.user.id, full_name: fullName, email, phone: phone || null, staff_id: staffId || null, department: department || null, department_id: await lookupDepartmentId(department), is_active: isActive, status: isActive ? "active" : "inactive", updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (iErr) { console.error(iErr.message); return jsonResponse({ error: "Teacher auth account created but profile save failed: " + iErr.message }, 500, headers); }
    for (const a of assignments as any[]) {
      const className = optionalText(a?.class_name, 80);
      const subject = optionalText(a?.subject, 120);
      const semesterName = optionalText(a?.semester_name, 120);
      const academicYear = optionalText(a?.academic_year, 40);
      const programme = optionalText(a?.programme, 160);
      const aDept = optionalText(a?.department, 120) || department || null;
      if (!className || !subject) continue;
      const payload: Record<string, unknown> = { teacher_user_id: created.user.id, class_name: className, subject, semester_name: semesterName || null, department: aDept, is_active: true };
      if (academicYear) payload.academic_year = academicYear;
      if (programme) payload.programme = programme;
      const { error: asErr } = await adminClient.from("teacher_class_assignments").insert(payload);
      if (asErr) console.error("assignment insert", asErr.message);
    }
    return jsonResponse({ ok: true, user_id: created.user.id }, 200, headers);
  }

  if (body.action === "add_teacher_assignment") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const teacherUserId = typeof body.teacher_user_id === "string" ? body.teacher_user_id : "";
    const className = optionalText(body.class_name, 80);
    const subject = optionalText(body.subject, 120);
    const semesterName = optionalText(body.semester_name, 120);
    const academicYear = optionalText(body.academic_year, 40);
    const department = optionalText(body.department, 120);
    const programme = optionalText(body.programme, 160);
    if (!isUuid(teacherUserId) || !className || !subject) return jsonResponse({ error: "Teacher, class, and subject are required." }, 400, headers);

    const { data: teacher } = await adminClient.from("teachers").select("user_id,is_active,status,department").eq("user_id", teacherUserId).maybeSingle();
    if (!teacher) return jsonResponse({ error: "Teacher account was not found." }, 404, headers);
    if (teacher.is_active === false || teacher.status === "inactive") return jsonResponse({ error: "This teacher account is inactive. Activate it before assigning classes." }, 400, headers);

    // Prevent duplicate active assignment for same teacher/class/subject/semester.
    let dupQ = adminClient.from("teacher_class_assignments").select("id").eq("teacher_user_id", teacherUserId).ilike("class_name", className).ilike("subject", subject).eq("is_active", true);
    if (semesterName) dupQ = dupQ.ilike("semester_name", semesterName); else dupQ = dupQ.is("semester_name", null);
    const { data: dup } = await dupQ.maybeSingle();
    if (dup) return jsonResponse({ error: "This active assignment already exists for the selected teacher." }, 409, headers);

    const payload: Record<string, unknown> = { teacher_user_id: teacherUserId, class_name: className, subject, semester_name: semesterName || null, department: department || teacher.department || null, is_active: true, updated_at: new Date().toISOString() };
    // optional columns added by hardening migration; include only when provided to remain compatible pre-migration.
    if (academicYear) payload.academic_year = academicYear;
    if (programme) payload.programme = programme;
    const { error } = await adminClient.from("teacher_class_assignments").insert(payload);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not add assignment. " + (error.message.includes("duplicate") ? "This assignment already exists." : "Please check the details and try again.") }, 400, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }




  if (body.action === "list_teacher_requests") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    let { data, error } = await adminClient
      .from("teacher_account_requests")
      .select("id, requested_by, hod_department, full_name, staff_id, email, phone, department, programme, class_name, subject, semester_name, academic_year, notes, status, admin_note, reviewed_by, reviewed_at, approved_teacher_user_id, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error && /column|schema cache/i.test(error.message)) {
      const fb = await adminClient
        .from("teacher_account_requests")
        .select("id, requested_by, hod_department, full_name, staff_id, email, phone, department, notes, status, admin_note, reviewed_by, reviewed_at, approved_teacher_user_id, created_at")
        .order("created_at", { ascending: false })
        .limit(200);
      data = fb.data as any; error = fb.error as any;
    }
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not load teacher requests." }, 500, headers); }

    // Self-registered teachers awaiting admin approval (no department selected by teacher).
    let registrations: any[] = [];
    const { data: regRows, error: regErr } = await adminClient
      .from("teachers")
      .select("user_id, full_name, staff_id, email, phone, approval_status, status, is_active, rejected_reason, created_at, updated_at")
      .in("approval_status", ["pending", "rejected", "suspended"])
      .order("created_at", { ascending: false })
      .limit(200);
    if (!regErr) registrations = regRows || [];
    else {
      // fallback before migration
      const fb = await adminClient.from("teachers").select("user_id, full_name, staff_id, email, phone, status, is_active, created_at, updated_at").eq("status", "pending").order("created_at", { ascending: false }).limit(200);
      registrations = (fb.data || []).map((t:any) => ({ ...t, approval_status: 'pending' }));
    }

    return jsonResponse({ requests: data || [], registrations }, 200, headers);
  }

  if (body.action === "reject_teacher_request") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const requestId = typeof body.request_id === "string" ? body.request_id : "";
    const adminNote = optionalText(body.admin_note, 500);
    if (!isUuid(requestId)) return jsonResponse({ error: "A valid request ID is required." }, 400, headers);
    if (!adminNote) return jsonResponse({ error: "A rejection reason is required." }, 400, headers);
    const { data: reqRow } = await adminClient.from("teacher_account_requests").select("id, status, requested_by, full_name, hod_department").eq("id", requestId).maybeSingle();
    if (!reqRow) return jsonResponse({ error: "Request not found." }, 404, headers);
    if (reqRow.status !== "pending") return jsonResponse({ error: "Only pending requests can be rejected." }, 409, headers);
    const { error } = await adminClient.from("teacher_account_requests").update({ status: "rejected", admin_note: adminNote, reviewed_by: userResult.user.id, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", requestId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not reject request." }, 500, headers); }
    await notify({
      recipient_role: "hod", recipient_user_id: reqRow.requested_by, recipient_department: reqRow.hod_department || null,
      event_type: "teacher_request_rejected",
      title: "Teacher request rejected",
      body: `The teacher registration request for ${reqRow.full_name || "a teacher"} was rejected. Reason: ${adminNote}`,
      link_view: "teachers", related_entity_type: "teacher_account_requests", related_entity_id: requestId,
    });
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "approve_teacher_registration") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const userId = typeof body.user_id === "string" ? body.user_id : "";
    if (!isUuid(userId)) return jsonResponse({ error: "A valid teacher account ID is required." }, 400, headers);
    const { data: t } = await adminClient.from("teachers").select("user_id, full_name, email, approval_status, status").eq("user_id", userId).maybeSingle();
    if (!t) return jsonResponse({ error: "Teacher registration not found." }, 404, headers);
    const st = String((t as any).approval_status || t.status || "").toLowerCase();
    if (st === "approved") return jsonResponse({ ok: true, already: true }, 200, headers);
    const { error } = await adminClient.from("teachers").update({ approval_status: "approved", status: "active", is_active: true, approved_at: new Date().toISOString(), approved_by: userResult.user.id, rejected_reason: null, updated_at: new Date().toISOString() }).eq("user_id", userId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not approve teacher registration." }, 500, headers); }
    await adminClient.from("teacher_self_registrations").update({ status: "approved", reviewed_by: userResult.user.id, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("user_id", userId);
    await adminClient.from("notifications").insert({ recipient_role: "teacher", recipient_user_id: userId, event_type: "teacher_registration_approved", title: "Teacher account approved", body: "Your teacher account has been approved. You can now sign in and view classes assigned to you.", link_view: "overview", related_entity_type: "teachers", related_entity_id: userId });
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "reject_teacher_registration") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const userId = typeof body.user_id === "string" ? body.user_id : "";
    const reason = optionalText(body.reason || body.admin_note, 500);
    if (!isUuid(userId)) return jsonResponse({ error: "A valid teacher account ID is required." }, 400, headers);
    if (!reason) return jsonResponse({ error: "A rejection reason is required." }, 400, headers);
    const { data: t } = await adminClient.from("teachers").select("user_id, full_name, email").eq("user_id", userId).maybeSingle();
    if (!t) return jsonResponse({ error: "Teacher registration not found." }, 404, headers);
    const { error } = await adminClient.from("teachers").update({ approval_status: "rejected", status: "rejected", is_active: false, rejected_reason: reason, approved_by: userResult.user.id, approved_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("user_id", userId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not reject teacher registration." }, 500, headers); }
    await adminClient.from("teacher_self_registrations").update({ status: "rejected", admin_note: reason, reviewed_by: userResult.user.id, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("user_id", userId);
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "suspend_teacher_registration") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const userId = typeof body.user_id === "string" ? body.user_id : "";
    if (!isUuid(userId)) return jsonResponse({ error: "A valid teacher account ID is required." }, 400, headers);
    const { error } = await adminClient.from("teachers").update({ approval_status: "suspended", status: "suspended", is_active: false, suspended_at: new Date().toISOString(), suspended_by: userResult.user.id, updated_at: new Date().toISOString() }).eq("user_id", userId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not suspend teacher account." }, 500, headers); }
    await adminClient.from("teacher_self_registrations").update({ status: "suspended", reviewed_by: userResult.user.id, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("user_id", userId);
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "approve_teacher_request") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const requestId = typeof body.request_id === "string" ? body.request_id : "";
    const password = typeof body.password === "string" ? body.password : "";
    const adminNote = optionalText(body.admin_note, 500);
    if (!isUuid(requestId)) return jsonResponse({ error: "A valid request ID is required." }, 400, headers);
    if (password.length < 8) return jsonResponse({ error: "Temporary password must be at least 8 characters." }, 400, headers);

    const { data: reqRow, error: reqErr } = await adminClient.from("teacher_account_requests").select("*").eq("id", requestId).maybeSingle();
    if (reqErr || !reqRow) return jsonResponse({ error: "Request not found." }, 404, headers);
    if (reqRow.status !== "pending") return jsonResponse({ error: "Only pending requests can be approved." }, 409, headers);

    const fullName = String(reqRow.full_name || "").trim();
    const email = String(reqRow.email || "").trim().toLowerCase();
    const staffId = reqRow.staff_id ? String(reqRow.staff_id).trim() : null;
    const phone = reqRow.phone ? String(reqRow.phone).trim() : null;
    const department = reqRow.department ? String(reqRow.department).trim() : (reqRow.hod_department ? String(reqRow.hod_department).trim() : null);
    const programme = reqRow.programme ? String(reqRow.programme).trim() : department;
    const className = reqRow.class_name ? String(reqRow.class_name).trim() : null;
    const subject = reqRow.subject ? String(reqRow.subject).trim() : null;
    const semesterName = reqRow.semester_name ? String(reqRow.semester_name).trim() : null;
    const academicYear = reqRow.academic_year ? String(reqRow.academic_year).trim() : null;

    if (staffId) {
      const { data: dupStaff } = await adminClient.from("teachers").select("user_id").eq("staff_id", staffId).maybeSingle();
      if (dupStaff) return jsonResponse({ error: "This staff ID is already in use." }, 409, headers);
      const { data: dupHodStaff } = await adminClient.from("hods").select("user_id").eq("staff_id", staffId).maybeSingle();
      if (dupHodStaff) return jsonResponse({ error: "This staff ID is already in use." }, 409, headers);
    }
    const { data: dupEmail } = await adminClient.from("teachers").select("user_id").ilike("email", email).maybeSingle();
    if (dupEmail) return jsonResponse({ error: "A teacher account with this email already exists." }, 409, headers);

    const { data: created, error: cErr } = await adminClient.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName, role: "teacher", department: department || "", phone: phone || "" } });
    if (cErr || !created?.user) { console.error("approve_teacher_request auth", cErr?.message); return jsonResponse({ error: cErr?.message || "Could not create teacher account." }, 400, headers); }

    const { error: iErr } = await adminClient.from("teachers").upsert({ user_id: created.user.id, full_name: fullName, email, phone, staff_id: staffId, department, department_id: await lookupDepartmentId(department), is_active: true, status: "active", updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (iErr) { console.error(iErr.message); await adminClient.auth.admin.deleteUser(created.user.id); return jsonResponse({ error: "Teacher auth account created but profile save failed: " + iErr.message }, 500, headers); }

    if (className && subject) {
      const assignPayload: Record<string, unknown> = {
        teacher_user_id: created.user.id,
        class_name: className,
        subject,
        semester_name: semesterName || null,
        department: department || null,
        is_active: true,
        updated_at: new Date().toISOString(),
      };
      if (academicYear) assignPayload.academic_year = academicYear;
      if (programme) assignPayload.programme = programme;
      const { error: aErr } = await adminClient.from("teacher_class_assignments").insert(assignPayload);
      if (aErr) console.error("approve_teacher_request assignment", aErr.message);
    }

    const { error: upErr } = await adminClient.from("teacher_account_requests").update({ status: "approved", admin_note: adminNote || null, reviewed_by: userResult.user.id, reviewed_at: new Date().toISOString(), approved_teacher_user_id: created.user.id, updated_at: new Date().toISOString() }).eq("id", requestId);
    if (upErr) { console.error(upErr.message); return jsonResponse({ error: "Teacher created but request status update failed: " + upErr.message }, 500, headers); }

    await notify({
      recipient_role: "hod", recipient_user_id: reqRow.requested_by, recipient_department: reqRow.hod_department || null,
      event_type: "teacher_request_approved",
      title: "Teacher request approved",
      body: `${fullName} (${email}) was approved and their teacher account is now active.`,
      link_view: "teachers", related_entity_type: "teacher_account_requests", related_entity_id: requestId,
    });

    return jsonResponse({ ok: true, user_id: created.user.id }, 200, headers);
  }

  if (body.action === "list_student_requests") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const { data, error } = await adminClient
      .from("student_account_requests")
      .select("id, requested_by, hod_department, full_name, date_of_birth, gender, phone, contact_email, hometown, guardian_name, guardian_phone, guardian_email, department, programme, class_name, house, notes, status, admin_note, reviewed_by, reviewed_at, approved_student_user_id, approved_student_id, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not load student requests." }, 500, headers); }
    return jsonResponse({ requests: data || [] }, 200, headers);
  }

  if (body.action === "reject_student_request") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const requestId = typeof body.request_id === "string" ? body.request_id : "";
    const adminNote = optionalText(body.admin_note, 500);
    if (!isUuid(requestId)) return jsonResponse({ error: "A valid request ID is required." }, 400, headers);
    const { data: reqRow } = await adminClient.from("student_account_requests").select("id, status, requested_by, full_name, hod_department").eq("id", requestId).maybeSingle();
    if (!reqRow) return jsonResponse({ error: "Request not found." }, 404, headers);
    if (reqRow.status !== "pending") return jsonResponse({ error: "Only pending requests can be rejected." }, 409, headers);
    if (!adminNote) return jsonResponse({ error: "A rejection reason is required." }, 400, headers);
    const { error } = await adminClient.from("student_account_requests").update({ status: "rejected", admin_note: adminNote, reviewed_by: userResult.user.id, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", requestId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not reject request." }, 500, headers); }
    await notify({
      recipient_role: "hod", recipient_user_id: reqRow.requested_by, recipient_department: reqRow.hod_department || null,
      event_type: "student_request_rejected",
      title: "Student request rejected",
      body: `The student account request for ${reqRow.full_name || "a student"} was rejected. Reason: ${adminNote}`,
      link_view: "students", related_entity_type: "student_account_requests", related_entity_id: requestId,
    });
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "approve_student_request") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const requestId = typeof body.request_id === "string" ? body.request_id : "";
    const adminNote = optionalText(body.admin_note, 500);
    if (!isUuid(requestId)) return jsonResponse({ error: "A valid request ID is required." }, 400, headers);

    const { data: reqRow, error: reqErr } = await adminClient.from("student_account_requests").select("*").eq("id", requestId).maybeSingle();
    if (reqErr || !reqRow) return jsonResponse({ error: "Request not found." }, 404, headers);
    if (reqRow.status !== "pending") return jsonResponse({ error: "Only pending requests can be approved." }, 409, headers);

    const fullName = String(reqRow.full_name || "").trim();
    const programmeChoice = String(reqRow.programme || reqRow.department || reqRow.hod_department || "").trim();
    const department = String(reqRow.department || reqRow.hod_department || "").trim() || null;
    const className = reqRow.class_name ? String(reqRow.class_name).trim() : null;
    const house = reqRow.house ? String(reqRow.house).trim() : null;
    const admissionYear = new Date().getFullYear();
    if (!fullName || !programmeChoice) return jsonResponse({ error: "Student name and course/programme are required." }, 400, headers);
    if (house && !["Axorlu", "Gbordzor", "Wenya", "Tamakloe"].includes(house)) return jsonResponse({ error: "Invalid house selection." }, 400, headers);

    const { data: inserted, error: insertError } = await adminClient.from("admission_applications").insert({
      applicant_name: fullName,
      date_of_birth: reqRow.date_of_birth || "2000-01-01",
      gender: reqRow.gender || null,
      applicant_phone: reqRow.phone || null,
      applicant_email: reqRow.contact_email || null,
      home_address: reqRow.hometown || null,
      guardian_name: reqRow.guardian_name || null,
      guardian_phone: reqRow.guardian_phone || null,
      guardian_email: reqRow.guardian_email || null,
      previous_school: null,
      programme_choice: programmeChoice,
      academic_results: { notes: "HOD student account request" },
      source: "staff",
      status: "accepted",
      house,
      admission_year: admissionYear,
      created_by: userResult.user.id,
      reviewed_by: userResult.user.id,
    }).select("id").single();
    if (insertError || !inserted) {
      console.error("approve_student_request application", insertError?.code);
      return jsonResponse({ error: "Could not create the student admission record." }, 500, headers);
    }
    const applicationId = inserted.id;

    const { data: studentId, error: allocErr } = await adminClient.rpc("allocate_student_id_for_application", {
      p_actor_user_id: userResult.user.id,
      p_application_id: applicationId,
      p_admission_year: admissionYear,
    });
    if (allocErr || !studentId) {
      console.error("approve_student_request allocate", allocErr?.code);
      await adminClient.from("admission_applications").delete().eq("id", applicationId);
      return jsonResponse({ error: "Student ID could not be assigned. Please try again." }, 500, headers);
    }

    const passwordAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    const passwordBytes = crypto.getRandomValues(new Uint8Array(10));
    const temporaryPassword = Array.from(passwordBytes, (b) => passwordAlphabet[b % passwordAlphabet.length]).join("");
    const loginEmail = `${String(studentId).toLowerCase()}@students.anlo.invalid`;
    const { data: createdUser, error: createUserError } = await adminClient.auth.admin.createUser({
      email: loginEmail,
      password: temporaryPassword,
      email_confirm: true,
      app_metadata: { must_change_password: false },
      user_metadata: { full_name: fullName, role: "student" },
    });
    if (createUserError || !createdUser?.user) {
      console.error("approve_student_request auth", createUserError?.status);
      await adminClient.from("admission_applications").delete().eq("id", applicationId);
      return jsonResponse({ error: "Student login could not be created. No record was kept." }, 500, headers);
    }

    const { error: enrollErr } = await adminClient.rpc("complete_admission_enrollment", {
      p_actor_user_id: userResult.user.id,
      p_application_id: applicationId,
      p_student_user_id: createdUser.user.id,
      p_house: house || null,
    });
    if (enrollErr) {
      console.error("approve_student_request enrollment", enrollErr.code);
      await adminClient.auth.admin.deleteUser(createdUser.user.id);
      await adminClient.from("admission_applications").delete().eq("id", applicationId);
      return jsonResponse({ error: "Student enrollment failed. No account was created." }, 500, headers);
    }
    await saveStudentAccessCredential({
      userId: createdUser.user.id,
      studentId: String(studentId),
      password: temporaryPassword,
      issuedBy: userResult.user.id,
    });

    const profileUpdates: Record<string, unknown> = {
      programme: programmeChoice,
      department,
      department_id: await lookupDepartmentId(department),
      updated_at: new Date().toISOString(),
    };
    if (className) profileUpdates.form = className;
    const { error: pErr } = await adminClient.from("student_profiles").update(profileUpdates).eq("user_id", createdUser.user.id);
    if (pErr) console.error("approve_student_request profile update", pErr.message);

    const { error: upErr } = await adminClient.from("student_account_requests").update({
      status: "approved",
      admin_note: adminNote || null,
      reviewed_by: userResult.user.id,
      reviewed_at: new Date().toISOString(),
      approved_student_user_id: createdUser.user.id,
      approved_student_id: String(studentId),
      updated_at: new Date().toISOString(),
    }).eq("id", requestId);
    if (upErr) { console.error(upErr.message); return jsonResponse({ error: "Student created but request status update failed: " + upErr.message }, 500, headers); }
    await notify({
      recipient_role: "hod", recipient_user_id: reqRow.requested_by, recipient_department: reqRow.hod_department || null,
      event_type: "student_request_approved",
      title: "Student request approved",
      body: `${fullName} was approved and enrolled with student ID ${studentId}.`,
      link_view: "students", related_entity_type: "student_account_requests", related_entity_id: requestId,
    });

    const parentAccess = await issueParentAccess({
      studentUserId: createdUser.user.id,
      studentId: String(studentId),
      studentName: fullName,
      guardianName: reqRow.guardian_name,
      guardianEmail: reqRow.guardian_email,
      guardianPhone: reqRow.guardian_phone,
    });
    return jsonResponse({ ok: true, student_id: String(studentId), temporary_password: temporaryPassword, user_id: createdUser.user.id, parent_access: parentAccess }, 200, headers);
  }
  // ---------- Admin portal: dashboard, HOD result workflow, notifications ----------
  if ([
    "get_dashboard_stats", "list_result_submissions", "get_result_submission",
    "approve_result_submission", "reject_result_submission", "publish_result_submission",
    "list_result_approval_history", "list_notifications", "mark_notification_read",
    "mark_all_notifications_read",
  ].includes(body.action)) {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);

    async function buildActivities() {
      const [{ data: history }, { data: reqs }, { data: notes }] = await Promise.all([
        adminClient.from("result_approval_history")
          .select("id, action, actor_role, comment, created_at, submission_id").order("created_at", { ascending: false }).limit(15),
        adminClient.from("teacher_account_requests")
          .select("id, full_name, status, admin_note, reviewed_at, hod_department").not("reviewed_at", "is", null).order("reviewed_at", { ascending: false }).limit(10),
        adminClient.from("notifications")
          .select("id, event_type, title, body, created_at").eq("recipient_role", "admin").order("created_at", { ascending: false }).limit(15),
      ]);
      const entries: any[] = [];
      for (const h of (history || [])) {
        entries.push({
          id: "hist-" + h.id, created_at: h.created_at,
          title: h.action === "submitted" ? "HOD submitted results" :
            h.action === "admin_approved" ? "Administrator approved results" :
            h.action === "admin_rejected" ? "Administrator rejected results" : "Results published",
          body: h.comment || (h.actor_role === "admin" ? "Admin action" : "HOD action"),
          link_view: h.action === "published" ? "published-results" :
            h.action === "admin_rejected" ? "rejected-results" : "hod-submissions",
        });
      }
      for (const r of (reqs || [])) {
        entries.push({
          id: "req-" + r.id, created_at: r.reviewed_at,
          title: r.status === "approved" ? "Teacher request approved" : "Teacher request rejected",
          body: `${r.full_name || "Teacher"} (${r.hod_department || "HOD"})${r.admin_note ? " — " + r.admin_note : ""}`,
          link_view: "teacher-approvals",
        });
      }
      for (const n of (notes || [])) {
        entries.push({ id: "note-" + n.id, created_at: n.created_at, title: n.title, body: n.body, link_view: n.link_view || "notifications" });
      }
      return entries.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || ""))).slice(0, 14);
    }

    if (body.action === "get_dashboard_stats") {
      const [hodsRes, pendingTeacherRes, approvedTeacherRes, pendingSubRes, gradesRes, activeTeacherRes] = await Promise.all([
        adminClient.from("hods").select("user_id, is_active"),
        adminClient.from("teacher_account_requests").select("id").eq("status", "pending"),
        adminClient.from("teacher_account_requests").select("id").eq("status", "approved"),
        adminClient.from("result_submissions").select("id").eq("status", "pending"),
        adminClient.from("student_grades").select("status"),
        adminClient.from("teachers").select("user_id").eq("is_active", true),
      ]);
      const grades = gradesRes.data || [];
      const countStatus = (s: string) => grades.filter((g: any) => g.status === s).length;
      const { data: notifs } = await adminClient.from("notifications").select("id").eq("recipient_role", "admin");
      const { data: reads } = await adminClient.from("notification_reads").select("notification_id").eq("user_id", userResult.user.id);
      const readIds = new Set((reads || []).map((r: any) => r.notification_id));
      const activities = await buildActivities();
      return jsonResponse({
        stats: {
          total_hods: (hodsRes.data || []).length,
          active_hods: (hodsRes.data || []).filter((h: any) => h.is_active).length,
          pending_teacher_approvals: (pendingTeacherRes.data || []).length,
          approved_teacher_requests: (approvedTeacherRes.data || []).length,
          active_teachers: (activeTeacherRes.data || []).length,
          pending_hod_submissions: (pendingSubRes.data || []).length,
          results_under_review: countStatus("under_review"),
          approved_results: countStatus("approved"),
          rejected_results: countStatus("rejected"),
          published_results: countStatus("published"),
          unread_notifications: (notifs || []).filter((n: any) => !readIds.has(n.id)).length,
        },
        activities,
      }, 200, headers);
    }

    async function getHodNames(ids: string[]) {
      const map: Record<string, string> = {};
      if (!ids.length) return map;
      const { data } = await adminClient.from("hods").select("user_id, full_name, department").in("user_id", ids);
      for (const h of (data || [])) map[h.user_id] = h.full_name || h.department || "HOD";
      return map;
    }

    if (body.action === "get_result_settings") {
      const { data: setting } = await adminClient.from("result_settings").select("id,name,assessment_max,examination_max,is_active").eq("is_active", true).order("created_at", { ascending: false }).limit(1).maybeSingle();
      const bands = setting?.id ? (await adminClient.from("result_grade_bands").select("grade_code,min_score,max_score,remark,sort_order").eq("setting_id", setting.id).order("min_score", { ascending: false })).data || [] : [];
      return jsonResponse({ setting: setting || { assessment_max: 30, examination_max: 70 }, bands }, 200, headers);
    }

    if (body.action === "save_result_settings") {
      const assessmentMax = Number(body.assessment_max);
      const examinationMax = Number(body.examination_max);
      const bands = Array.isArray(body.bands) ? body.bands : [];
      if (!Number.isFinite(assessmentMax) || !Number.isFinite(examinationMax) || assessmentMax < 0 || examinationMax <= 0 || (assessmentMax + examinationMax) !== 100) {
        return jsonResponse({ error: "Assessment and examination weights must total 100." }, 400, headers);
      }
      if (!bands.length) return jsonResponse({ error: "At least one grade band is required." }, 400, headers);
      const cleaned = bands.map((b: any, i: number) => ({ grade_code: String(b.grade_code||'').trim(), min_score: Number(b.min_score), max_score: Number(b.max_score), remark: String(b.remark||'').trim()||null, sort_order: i+1 }));
      for (const b of cleaned) {
        if (!b.grade_code) return jsonResponse({ error: "Each grade band needs a grade code." }, 400, headers);
        if (!Number.isFinite(b.min_score) || !Number.isFinite(b.max_score) || b.min_score < 0 || b.max_score > 100 || b.min_score > b.max_score) return jsonResponse({ error: `Invalid score range for ${b.grade_code}.` }, 400, headers);
      }
      await adminClient.from("result_settings").update({ is_active: false, updated_at: new Date().toISOString() }).eq("is_active", true);
      const { data: created, error: cErr } = await adminClient.from("result_settings").insert({ name: String(body.name||'Default ATI Result Policy'), assessment_max: assessmentMax, examination_max: examinationMax, is_active: true, created_by: user.id, updated_at: new Date().toISOString() }).select("id,name,assessment_max,examination_max,is_active").single();
      if (cErr || !created) return jsonResponse({ error: "Could not save result settings." }, 500, headers);
      const { error: bErr } = await adminClient.from("result_grade_bands").insert(cleaned.map((b: any) => ({ ...b, setting_id: created.id })));
      if (bErr) return jsonResponse({ error: "Could not save grade bands." }, 500, headers);
      return jsonResponse({ ok: true, setting: created, bands: cleaned }, 200, headers);
    }

    if (body.action === "list_result_batches") {
      const statusFilter = String(body.status || "").trim();
      let q = adminClient.from("result_upload_batches").select("id,teacher_user_id,department,class_name,subject,semester_name,academic_year,file_name,status,row_count,valid_row_count,error_count,summary_json,hod_comment,admin_comment,created_at,updated_at,submitted_to_hod_at,hod_reviewed_at").order("created_at", { ascending: false }).limit(150);
      if (statusFilter) q = q.eq("status", statusFilter);
      const { data, error } = await q;
      if (error) return jsonResponse({ error: "Could not load result batches." }, 500, headers);
      return jsonResponse({ batches: data || [] }, 200, headers);
    }

    async function ensureSemestersForStudents(semesterName: string, userIds: string[]) {
      if (!semesterName || !userIds.length) return;
      const { data: existing } = await adminClient.from("academic_semesters")
        .select("id,user_id").in("user_id", userIds).eq("name", semesterName);
      const have = new Set((existing || []).map((r: any) => r.user_id));
      const missing = userIds.filter((id) => !have.has(id));
      if (!missing.length) return;
      const rows = missing.map((id) => ({ user_id: id, name: semesterName, is_current: false }));
      const { error } = await adminClient.from("academic_semesters").upsert(rows, { onConflict: "user_id,name", ignoreDuplicates: true });
      if (error) console.error("ensureSemestersForStudents", error.message);
    }

    if (body.action === "admin_review_result_batch") {
      const batchId = String(body.batch_id || "").trim();
      const decision = String(body.decision || "").trim(); // approve | return | publish
      const comment = String(body.comment || "").trim() || null;
      if (!isUuid(batchId) || !["approve","return","publish"].includes(decision)) return jsonResponse({ error: "batch_id and a valid decision are required." }, 400, headers);
      if (decision === "return" && !comment) return jsonResponse({ error: "A reason/comment is required when returning a batch." }, 400, headers);
      const { data: batch } = await adminClient.from("result_upload_batches").select("*").eq("id", batchId).maybeSingle();
      if (!batch) return jsonResponse({ error: "Batch not found." }, 404, headers);
      const now = new Date().toISOString();
      const { data: profs } = await adminClient.from("student_profiles").select("user_id").eq("form", batch.class_name).is("deleted_at", null);
      const ids = (profs||[]).map((p:any)=>p.user_id);
      await ensureSemestersForStudents(batch.semester_name, ids);
      const { data: tRows } = ids.length ? await adminClient.from("academic_semesters").select("id").in("user_id", ids).eq("name", batch.semester_name) : { data: [] as any[] };
      const semesterIds = (tRows||[]).map((t:any)=>t.id);
      if (decision === "approve") {
        if (!["HOD Approved","Admin Approved","Returned by Administrator"].includes(String(batch.status))) return jsonResponse({ error: `This batch is ${batch.status} and cannot be approved now.` }, 409, headers);
        if (semesterIds.length) await adminClient.from("student_grades").update({ status: "approved", admin_approved_at: now, admin_approved_by: user.id, updated_at: now }).in("semester_id", semesterIds).eq("subject", batch.subject).eq("upload_batch_id", batchId).in("status", ["approved","submitted","under_review"]);
        await adminClient.from("result_upload_batches").update({ status: "Admin Approved", admin_reviewed_at: now, admin_reviewed_by: user.id, admin_comment: comment, updated_at: now }).eq("id", batchId);
      } else if (decision === "publish") {
        if (!["Admin Approved","HOD Approved","Published"].includes(String(batch.status))) return jsonResponse({ error: `This batch is ${batch.status} and cannot be published now.` }, 409, headers);
        if (semesterIds.length) await adminClient.from("student_grades").update({ status: "published", is_published: true, published_at: now, published_by: user.id, admin_approved_at: now, admin_approved_by: user.id, updated_at: now }).in("semester_id", semesterIds).eq("subject", batch.subject).eq("upload_batch_id", batchId).in("status", ["approved","published"]);
        await adminClient.from("result_upload_batches").update({ status: "Published", published_at: now, published_by: user.id, admin_reviewed_at: now, admin_reviewed_by: user.id, admin_comment: comment, updated_at: now }).eq("id", batchId);
      } else {
        if (["Published"].includes(String(batch.status))) return jsonResponse({ error: "Published batches cannot be returned by upload overwrite; use correction workflow." }, 409, headers);
        if (semesterIds.length) await adminClient.from("student_grades").update({ status: "rejected", is_published: false, review_comment: comment, reviewed_at: now, reviewed_by: user.id, updated_at: now }).in("semester_id", semesterIds).eq("subject", batch.subject).eq("upload_batch_id", batchId).neq("status", "published");
        await adminClient.from("result_upload_batches").update({ status: "Returned by Administrator", admin_reviewed_at: now, admin_reviewed_by: user.id, admin_comment: comment, updated_at: now }).eq("id", batchId);
      }
      try { await adminClient.from("result_audit_logs").insert({ actor_user_id: user.id, actor_role: "admin", action: `admin_${decision}_batch`, entity_type: "result_upload_batch", entity_id: batchId, details: { comment, status: batch.status, class_name: batch.class_name, subject: batch.subject, semester_name: batch.semester_name } }); } catch {}
      return jsonResponse({ ok: true }, 200, headers);
    }

    if (body.action === "list_result_submissions") {
      let q = adminClient.from("result_submissions")
        .select("id, submitted_by, hod_department, department_id, class_name, subject, semester_name, academic_year, grade_count, status, review_comment, reviewed_at, published_at, created_at, updated_at")
        .order("created_at", { ascending: false }).limit(200);
      for (const field of ["hod_department", "class_name", "subject", "semester_name", "academic_year", "status"]) {
        const val = optionalText(body[field], 160);
        if (val) q = q.eq(field, val);
      }
      const { data, error } = await q;
      if (error) { console.error(error.message); return jsonResponse({ error: "Could not load result submissions." }, 500, headers); }
      const hods = await getHodNames([...new Set((data || []).map((s: any) => s.submitted_by))]);
      return jsonResponse({ submissions: (data || []).map((s: any) => ({ ...s, hod_name: hods[s.submitted_by] || "HOD" })) }, 200, headers);
    }

    if (body.action === "get_result_submission") {
      const submissionId = typeof body.submission_id === "string" ? body.submission_id : "";
      if (!isUuid(submissionId)) return jsonResponse({ error: "A valid submission ID is required." }, 400, headers);
      const { data: sub, error } = await adminClient.from("result_submissions").select("*").eq("id", submissionId).maybeSingle();
      if (error || !sub) return jsonResponse({ error: "Submission not found." }, 404, headers);
      const [{ data: items }, { data: history }, hods] = await Promise.all([
        adminClient.from("result_submission_items").select("id, grade_id, user_id, student_id, student_name, assessment_score, examination_score, score, grade_code")
          .eq("submission_id", submissionId).order("student_name", { ascending: true }),
        adminClient.from("result_approval_history").select("id, action, actor_user_id, actor_role, comment, created_at")
          .eq("submission_id", submissionId).order("created_at", { ascending: true }),
        getHodNames([sub.submitted_by]),
      ]);
      return jsonResponse({ submission: { ...sub, hod_name: hods[sub.submitted_by] || "HOD" }, items: items || [], history: history || [] }, 200, headers);
    }

    if (["approve_result_submission", "reject_result_submission", "publish_result_submission"].includes(body.action)) {
      const submissionId = typeof body.submission_id === "string" ? body.submission_id : "";
      const comment = optionalText(body.comment, 1000);
      if (!isUuid(submissionId)) return jsonResponse({ error: "A valid submission ID is required." }, 400, headers);
      if (body.action === "reject_result_submission" && !comment) {
        return jsonResponse({ error: "A rejection reason is required." }, 400, headers);
      }
      const { data: sub, error: sErr } = await adminClient.from("result_submissions").select("*").eq("id", submissionId).maybeSingle();
      if (sErr || !sub) return jsonResponse({ error: "Submission not found." }, 404, headers);
      const expected = body.action === "publish_result_submission" ? "approved" : "pending";
      if (sub.status !== expected) {
        return jsonResponse({ error: `This submission is ${sub.status}; it must be ${expected} for this action.` }, 409, headers);
      }
      const { data: grades, error: gErr } = await adminClient.from("student_grades")
        .select("id, user_id, semester_id, subject").eq("submission_id", submissionId);
      if (gErr) { console.error(gErr.message); return jsonResponse({ error: "Could not load submitted grades." }, 500, headers); }
      const gradeIds = (grades || []).map((g: any) => g.id);
      const now = new Date().toISOString();
      const hods = await getHodNames([sub.submitted_by]);
      const hodName = hods[sub.submitted_by] || "HOD";
      const label = `${sub.class_name} · ${sub.subject} · ${sub.semester_name}`;

      if (body.action === "approve_result_submission") {
        if (gradeIds.length) {
          const { error: upErr } = await adminClient.from("student_grades").update({
            status: "approved", admin_approved_at: now, admin_approved_by: userResult.user.id,
            approved_at: now, approved_by: userResult.user.id,
            reviewed_by: null, reviewed_at: null, review_comment: null, updated_at: now,
          }).in("id", gradeIds);
          if (upErr) { console.error(upErr.message); return jsonResponse({ error: "Could not approve results." }, 500, headers); }
        }
        const { error: subErr } = await adminClient.from("result_submissions").update({
          status: "approved", reviewed_by: userResult.user.id, reviewed_at: now,
          review_comment: comment || null, updated_at: now,
        }).eq("id", submissionId);
        if (subErr) { console.error(subErr.message); return jsonResponse({ error: "Could not update submission." }, 500, headers); }
        await adminClient.from("result_approval_history").insert({ submission_id: submissionId, action: "admin_approved", actor_user_id: userResult.user.id, actor_role: "admin", comment: comment || null });
        for (const g of (grades || [])) {
          try { await adminClient.from("result_workflow_audit").insert({ grade_id: g.id, user_id: g.user_id, semester_id: g.semester_id, subject: g.subject, action: "approved", actor_user_id: userResult.user.id, actor_role: "admin", comment: comment || null }); } catch (_e) {}
        }
        await notify({
          recipient_role: "hod", recipient_user_id: sub.submitted_by, recipient_department: sub.hod_department,
          event_type: "result_submission_approved",
          title: "Results approved by administrator",
          body: `Your submission for ${label} (${sub.grade_count} students) was approved. It remains unpublished until the administrator authorizes publication.${comment ? " Note: " + comment : ""}`,
          link_view: "approved-results", related_entity_type: "result_submissions", related_entity_id: submissionId,
        });
        return jsonResponse({ ok: true, status: "approved", updated: gradeIds.length }, 200, headers);
      }

      if (body.action === "reject_result_submission") {
        if (gradeIds.length) {
          const { error: upErr } = await adminClient.from("student_grades").update({
            status: "rejected", review_comment: comment, reviewed_by: userResult.user.id, reviewed_at: now,
            admin_approved_at: null, admin_approved_by: null, submission_id: null, updated_at: now,
          }).in("id", gradeIds);
          if (upErr) { console.error(upErr.message); return jsonResponse({ error: "Could not reject results." }, 500, headers); }
        }
        const { error: subErr } = await adminClient.from("result_submissions").update({
          status: "rejected", review_comment: comment, reviewed_by: userResult.user.id,
          reviewed_at: now, updated_at: now,
        }).eq("id", submissionId);
        if (subErr) { console.error(subErr.message); return jsonResponse({ error: "Could not update submission." }, 500, headers); }
        await adminClient.from("result_approval_history").insert({ submission_id: submissionId, action: "admin_rejected", actor_user_id: userResult.user.id, actor_role: "admin", comment });
        for (const g of (grades || [])) {
          try { await adminClient.from("result_workflow_audit").insert({ grade_id: g.id, user_id: g.user_id, semester_id: g.semester_id, subject: g.subject, action: "rejected", actor_user_id: userResult.user.id, actor_role: "admin", comment }); } catch (_e) {}
        }
        await notify({
          recipient_role: "hod", recipient_user_id: sub.submitted_by, recipient_department: sub.hod_department,
          event_type: "result_submission_rejected",
          title: "Results rejected by administrator",
          body: `The submission for ${label} was rejected. Reason: ${comment}`,
          link_view: "rejected-results", related_entity_type: "result_submissions", related_entity_id: submissionId,
        });
        return jsonResponse({ ok: true, status: "rejected", updated: gradeIds.length }, 200, headers);
      }

      // publish_result_submission — administrator only
      if (gradeIds.length) {
        const { error: upErr } = await adminClient.from("student_grades").update({
          status: "published", published_by: userResult.user.id, published_at: now,
          is_published: true, submission_id: submissionId, updated_at: now,
        }).in("id", gradeIds);
        if (upErr) { console.error(upErr.message); return jsonResponse({ error: "Could not publish results." }, 500, headers); }

        // Make the published semester the student's current semester so the student portal
        // shows the results immediately under the Current tab.
        const publishedSemesters = new Map<string, string>();
        for (const g of (grades || []) as any[]) {
          if (g.user_id && g.semester_id) publishedSemesters.set(g.user_id, g.semester_id);
        }
        for (const [uid, semesterId] of publishedSemesters) {
          const { error: clearErr } = await adminClient.from("academic_semesters")
            .update({ is_current: false })
            .eq("user_id", uid).eq("is_current", true).neq("id", semesterId);
          if (clearErr) console.error("clear current semester", clearErr.message);
          const { error: setErr } = await adminClient.from("academic_semesters")
            .update({ is_current: true })
            .eq("user_id", uid).eq("id", semesterId);
          if (setErr) console.error("set current semester", setErr.message);
        }
      }
      const { error: subErr } = await adminClient.from("result_submissions").update({
        status: "published", published_by: userResult.user.id, published_at: now, updated_at: now,
      }).eq("id", submissionId);
      if (subErr) { console.error(subErr.message); return jsonResponse({ error: "Could not update submission." }, 500, headers); }
      await adminClient.from("result_approval_history").insert({ submission_id: submissionId, action: "published", actor_user_id: userResult.user.id, actor_role: "admin", comment: comment || "Official publication authorized" });
      for (const g of (grades || [])) {
        try { await adminClient.from("result_workflow_audit").insert({ grade_id: g.id, user_id: g.user_id, semester_id: g.semester_id, subject: g.subject, action: "published", actor_user_id: userResult.user.id, actor_role: "admin", comment: comment || "Official publication" }); } catch (_e) {}
      }
      const { data: items } = await adminClient.from("result_submission_items").select("user_id, student_name").eq("submission_id", submissionId);
      await notify({
        recipient_role: "hod", recipient_user_id: sub.submitted_by, recipient_department: sub.hod_department,
        event_type: "result_published",
        title: "Results officially published",
        body: `${label} (${sub.grade_count} students) has been published by the administrator.`,
        link_view: "published-results", related_entity_type: "result_submissions", related_entity_id: submissionId,
      });
      const { data: assigned } = await adminClient.from("teacher_class_assignments")
        .select("teacher_user_id").eq("class_name", sub.class_name).eq("subject", sub.subject).eq("is_active", true);
      for (const tid of [...new Set((assigned || []).map((a: any) => a.teacher_user_id).filter(Boolean))]) {
        await notify({
          recipient_role: "teacher", recipient_user_id: tid, recipient_department: sub.hod_department,
          event_type: "result_published", title: "Results officially published",
          body: `${label} has been published by the administrator.`,
          link_view: "students", related_entity_type: "result_submissions", related_entity_id: submissionId,
        });
      }
      for (const item of (items || [])) {
        if (item.user_id) {
          await notify({
            recipient_role: "student", recipient_user_id: item.user_id,
            event_type: "result_published", title: "Your results are published",
            body: `Your ${sub.subject} results for ${sub.semester_name} are now officially published.`,
            link_view: "results", related_entity_type: "result_submissions", related_entity_id: submissionId,
          });
        }
      }
      return jsonResponse({ ok: true, status: "published", updated: gradeIds.length }, 200, headers);
    }

    if (body.action === "list_result_approval_history") {
      const [{ data: hist }, { data: subs }] = await Promise.all([
        adminClient.from("result_approval_history").select("*").order("created_at", { ascending: false }).limit(150),
        adminClient.from("result_submissions").select("id, hod_department, class_name, subject, semester_name, academic_year, status"),
      ]);
      const subMap: Record<string, any> = {};
      for (const s of (subs || [])) subMap[s.id] = s;
      return jsonResponse({
        history: (hist || []).map((h: any) => ({ ...h, submission: subMap[h.submission_id] || null })),
      }, 200, headers);
    }

    if (body.action === "change_admin_password") {
      const currentPassword = typeof body.current_password === "string" ? body.current_password : "";
      const newPassword = typeof body.new_password === "string" ? body.new_password : "";
      if (currentPassword.length < 1) return jsonResponse({ error: "Current password is required." }, 400, headers);
      if (newPassword.length < 8) return jsonResponse({ error: "New password must be at least 8 characters." }, 400, headers);
      const { error: signErr } = await adminClient.auth.signInWithPassword({
        email: String(userResult.user.email || ""), password: currentPassword,
      });
      if (signErr) return jsonResponse({ error: "Current password is incorrect." }, 400, headers);
      const { error: updErr } = await adminClient.auth.admin.updateUserById(userResult.user.id, { password: newPassword });
      if (updErr) { console.error(updErr.message); return jsonResponse({ error: "Could not change password." }, 500, headers); }
      return jsonResponse({ ok: true }, 200, headers);
    }

    if (body.action === "list_notifications" || body.action === "mark_notification_read" || body.action === "mark_all_notifications_read") {
      if (body.action === "mark_notification_read") {
        const notificationId = typeof body.notification_id === "string" ? body.notification_id : "";
        if (!isUuid(notificationId)) return jsonResponse({ error: "A valid notification ID is required." }, 400, headers);
        const { data: note } = await adminClient.from("notifications").select("id, recipient_role").eq("id", notificationId).maybeSingle();
        if (!note || note.recipient_role !== "admin") return jsonResponse({ error: "Notification not found." }, 404, headers);
        await adminClient.from("notification_reads").upsert({ notification_id: notificationId, user_id: userResult.user.id }, { onConflict: "notification_id,user_id" });
        return jsonResponse({ ok: true }, 200, headers);
      }
      if (body.action === "mark_all_notifications_read") {
        const { data: notes } = await adminClient.from("notifications").select("id").eq("recipient_role", "admin");
        if ((notes || []).length) {
          await adminClient.from("notification_reads").upsert(
            (notes || []).map((n: any) => ({ notification_id: n.id, user_id: userResult.user.id })),
            { onConflict: "notification_id,user_id" },
          );
        }
        return jsonResponse({ ok: true }, 200, headers);
      }
      const { data } = await adminClient.from("notifications")
        .select("id, event_type, title, body, link_view, related_entity_type, related_entity_id, created_at")
        .eq("recipient_role", "admin").order("created_at", { ascending: false }).limit(200);
      const { data: reads } = await adminClient.from("notification_reads").select("notification_id").eq("user_id", userResult.user.id);
      const readIds = new Set((reads || []).map((r: any) => r.notification_id));
      return jsonResponse({ notifications: (data || []).map((n: any) => ({ ...n, is_read: readIds.has(n.id) })) }, 200, headers);
    }
  }

  if (body.action === "list_departments") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const { data: depts, error } = await adminClient.from("departments").select("id,name,code,description,is_active,created_at,updated_at").order("name");
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not load departments." }, 500, headers); }
    const { data: subjects } = await adminClient.from("department_subjects").select("id,department_id,subject_name,subject_code,subject_type,is_active,created_at").order("subject_name");
    const byDept = {};
    for (const s of (subjects || [])) {
      const k = s.department_id;
      if (!byDept[k]) byDept[k] = [];
      byDept[k].push(s);
    }
    const departments = (depts || []).map((d) => ({ ...d, subjects: byDept[d.id] || [] }));
    return jsonResponse({ departments }, 200, headers);
  }

  if (body.action === "create_department") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const name = optionalText(body.name, 160);
    const code = optionalText(body.code, 40);
    const description = optionalText(body.description, 500);
    if (!name) return jsonResponse({ error: "Department/programme name is required." }, 400, headers);
    const { data: dup } = await adminClient.from("departments").select("id").ilike("name", name).maybeSingle();
    if (dup) return jsonResponse({ error: "This department/programme already exists." }, 409, headers);
    const { data, error } = await adminClient.from("departments").insert({ name, code: code || null, description: description || null, is_active: true }).select("id").single();
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not create department." }, 500, headers); }
    return jsonResponse({ ok: true, id: data.id }, 200, headers);
  }

  if (body.action === "set_department_status") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const id = typeof body.department_id === "string" ? body.department_id : "";
    const isActive = Boolean(body.is_active);
    if (!isUuid(id)) return jsonResponse({ error: "Valid department ID is required." }, 400, headers);
    const { error } = await adminClient.from("departments").update({ is_active: isActive, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not update department." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "update_department") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const id = typeof body.department_id === "string" ? body.department_id : "";
    const name = optionalText(body.name, 160);
    const code = optionalText(body.code, 40);
    const description = optionalText(body.description, 500);
    if (!isUuid(id)) return jsonResponse({ error: "Valid department ID is required." }, 400, headers);
    if (!name) return jsonResponse({ error: "Department/programme name is required." }, 400, headers);
    const { data: dept } = await adminClient.from("departments").select("id, name").eq("id", id).maybeSingle();
    if (!dept) return jsonResponse({ error: "Department was not found." }, 404, headers);
    const oldName = String(dept.name || "").trim();
    const nameChanged = oldName.toLowerCase() !== name.toLowerCase();
    if (nameChanged) {
      const { data: dup } = await adminClient.from("departments").select("id").ilike("name", name).neq("id", id).maybeSingle();
      if (dup) return jsonResponse({ error: "Another department/programme with this name already exists." }, 409, headers);
      const usedBy: string[] = [];
      const safeOld = oldName.replace(/[\\%_]/g, "\\$&");
      const [hodsByLink, hodsByName, teachersByLink, teachersByName, studentsByLink, studentsByName, classes, assignments, studentReqsDept, studentReqsHod, teacherReqsDept, teacherReqsHod, submissions] = await Promise.all([
        adminClient.from("hods").select("user_id").eq("department_id", id).limit(1),
        adminClient.from("hods").select("user_id").ilike("department", safeOld).limit(1),
        adminClient.from("teachers").select("user_id").eq("department_id", id).limit(1),
        adminClient.from("teachers").select("user_id").ilike("department", safeOld).limit(1),
        adminClient.from("student_profiles").select("user_id").eq("department_id", id).is("deleted_at", null).limit(1),
        adminClient.from("student_profiles").select("user_id").ilike("department", safeOld).is("deleted_at", null).limit(1),
        adminClient.from("department_classes").select("id").eq("department_id", id).limit(1),
        safeOld ? adminClient.from("teacher_class_assignments").select("id").ilike("department", safeOld).limit(1) : Promise.resolve({ data: [] as any[] }),
        safeOld ? adminClient.from("student_account_requests").select("id").ilike("department", safeOld).limit(1) : Promise.resolve({ data: [] as any[] }),
        safeOld ? adminClient.from("student_account_requests").select("id").ilike("hod_department", safeOld).limit(1) : Promise.resolve({ data: [] as any[] }),
        safeOld ? adminClient.from("teacher_account_requests").select("id").ilike("department", safeOld).limit(1) : Promise.resolve({ data: [] as any[] }),
        safeOld ? adminClient.from("teacher_account_requests").select("id").ilike("hod_department", safeOld).limit(1) : Promise.resolve({ data: [] as any[] }),
        safeOld ? adminClient.from("result_submissions").select("id").ilike("hod_department", safeOld).limit(1) : Promise.resolve({ data: [] as any[] }),
      ]);
      if (hodsByLink.data?.length || hodsByName.data?.length) usedBy.push("HOD accounts");
      if (teachersByLink.data?.length || teachersByName.data?.length) usedBy.push("teachers");
      if (studentsByLink.data?.length || studentsByName.data?.length) usedBy.push("students");
      if (classes.data?.length) usedBy.push("department classes");
      if (assignments.data?.length) usedBy.push("teacher assignments");
      if (studentReqsDept.data?.length || studentReqsHod.data?.length) usedBy.push("student requests");
      if (teacherReqsDept.data?.length || teacherReqsHod.data?.length) usedBy.push("teacher requests");
      if (submissions.data?.length) usedBy.push("result submissions");
      if (usedBy.length) return jsonResponse({ error: `Cannot rename "${oldName}" because it is referenced by ${usedBy.join(", ")}. Update those records first, or create a new department instead.` }, 409, headers);
    }
    const { error } = await adminClient.from("departments").update({ name, code: code || null, description: description || null, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not update department." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "add_department_subject") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const departmentId = typeof body.department_id === "string" ? body.department_id : "";
    const subjectName = optionalText(body.subject_name, 160);
    const subjectCode = optionalText(body.subject_code, 40);
    const subjectType = (optionalText(body.subject_type, 20) || "core").toLowerCase();
    if (!isUuid(departmentId)) return jsonResponse({ error: "Select a valid department." }, 400, headers);
    if (!subjectName) return jsonResponse({ error: "Subject/course name is required." }, 400, headers);
    if (!['core','elective'].includes(subjectType)) return jsonResponse({ error: "Subject type must be core or elective." }, 400, headers);
    const { data: dept } = await adminClient.from("departments").select("id,name").eq("id", departmentId).maybeSingle();
    if (!dept) return jsonResponse({ error: "Department was not found." }, 404, headers);
    const { data: dup } = await adminClient.from("department_subjects").select("id").eq("department_id", departmentId).ilike("subject_name", subjectName).maybeSingle();
    if (dup) return jsonResponse({ error: "This subject is already added to the selected department." }, 409, headers);
    const { error } = await adminClient.from("department_subjects").insert({ department_id: departmentId, subject_name: subjectName, subject_code: subjectCode || null, subject_type: subjectType, is_active: true });
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not add subject." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "set_department_subject_status") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const id = typeof body.subject_id === "string" ? body.subject_id : "";
    const isActive = Boolean(body.is_active);
    if (!isUuid(id)) return jsonResponse({ error: "Valid subject ID is required." }, 400, headers);
    const { error } = await adminClient.from("department_subjects").update({ is_active: isActive, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not update subject." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "update_department_subject") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const id = typeof body.subject_id === "string" ? body.subject_id : "";
    const subjectName = optionalText(body.subject_name, 160);
    const subjectCode = optionalText(body.subject_code, 40);
    const subjectType = (optionalText(body.subject_type, 20) || "core").toLowerCase();
    if (!isUuid(id)) return jsonResponse({ error: "Valid subject ID is required." }, 400, headers);
    if (!subjectName) return jsonResponse({ error: "Subject/course name is required." }, 400, headers);
    if (!["core", "elective"].includes(subjectType)) return jsonResponse({ error: "Subject type must be core or elective." }, 400, headers);
    const { data: subject } = await adminClient.from("department_subjects").select("id, department_id, subject_name").eq("id", id).maybeSingle();
    if (!subject) return jsonResponse({ error: "Subject was not found." }, 404, headers);
    const oldName = String(subject.subject_name || "").trim();
    const nameChanged = oldName.toLowerCase() !== subjectName.toLowerCase();
    if (nameChanged) {
      const { data: dup } = await adminClient.from("department_subjects").select("id").eq("department_id", subject.department_id).ilike("subject_name", subjectName).neq("id", id).maybeSingle();
      if (dup) return jsonResponse({ error: "Another subject with this name already exists in the selected department." }, 409, headers);
      const safeOld = oldName.replace(/[\\%_]/g, "\\$&");
      const [assign, grades, submissions] = await Promise.all([
        adminClient.from("teacher_class_assignments").select("id").ilike("subject", safeOld).limit(1),
        adminClient.from("student_grades").select("id").ilike("subject", safeOld).limit(1),
        adminClient.from("result_submissions").select("id").ilike("subject", safeOld).limit(1),
      ]);
      const usedBy = [] as string[];
      if (assign.data?.length) usedBy.push("teacher assignments");
      if (grades.data?.length) usedBy.push("student scores");
      if (submissions.data?.length) usedBy.push("result submissions");
      if (usedBy.length) return jsonResponse({ error: `Cannot rename "${oldName}" because it is referenced by ${usedBy.join(", ")}. Update those records first, or create a new subject instead.` }, 409, headers);
    }
    const { error } = await adminClient.from("department_subjects").update({ subject_name: subjectName, subject_code: subjectCode || null, subject_type: subjectType, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not update subject." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "delete_department_subject") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const id = typeof body.subject_id === "string" ? body.subject_id : "";
    if (!isUuid(id)) return jsonResponse({ error: "Valid subject ID is required." }, 400, headers);
    const { data: subject } = await adminClient
      .from("department_subjects").select("id, department_id, subject_name").eq("id", id).maybeSingle();
    if (!subject) return jsonResponse({ error: "Subject was not found." }, 404, headers);
    const subjectName = String(subject.subject_name || "").trim();
    const usedBy: string[] = [];
    if (subjectName) {
      const safeName = subjectName.replace(/[\\%_]/g, "\\$&");
      const [assign, grades, submissions] = await Promise.all([
        adminClient.from("teacher_class_assignments").select("id").ilike("subject", safeName).limit(1),
        adminClient.from("student_grades").select("id").ilike("subject", safeName).limit(1),
        adminClient.from("result_submissions").select("id").ilike("subject", safeName).limit(1),
      ]);
      if (assign.data?.length) usedBy.push("teacher assignments");
      if (grades.data?.length) usedBy.push("student scores");
      if (submissions.data?.length) usedBy.push("result submissions");
    }
    if (usedBy.length) {
      return jsonResponse({
        error: `Cannot delete "${subjectName}" because it is referenced by ${usedBy.join(", ")}. Disable the subject instead or remove those records first.`,
      }, 409, headers);
    }
    const { error } = await adminClient.from("department_subjects").delete().eq("id", id);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not delete subject." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "delete_department") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const id = typeof body.department_id === "string" ? body.department_id : "";
    if (!isUuid(id)) return jsonResponse({ error: "Valid department ID is required." }, 400, headers);
    const { data: dept } = await adminClient.from("departments").select("id, name").eq("id", id).maybeSingle();
    if (!dept) return jsonResponse({ error: "Department was not found." }, 404, headers);
    const safeName = String(dept.name || "").replace(/[\\%_]/g, "\\$&");
    const [subjects, classes, hodsByLink, hodsByName, teachersByLink, teachersByName, studentsByLink, studentsByName, assignments, studentReqsDept, studentReqsHod, teacherReqsDept, teacherReqsHod, submissions] = await Promise.all([
      adminClient.from("department_subjects").select("id").eq("department_id", id).limit(1),
      adminClient.from("department_classes").select("id").eq("department_id", id).limit(1),
      adminClient.from("hods").select("user_id").eq("department_id", id).limit(1),
      safeName ? adminClient.from("hods").select("user_id").ilike("department", safeName).limit(1) : Promise.resolve({ data: [] as any[] }),
      adminClient.from("teachers").select("user_id").eq("department_id", id).limit(1),
      safeName ? adminClient.from("teachers").select("user_id").ilike("department", safeName).limit(1) : Promise.resolve({ data: [] as any[] }),
      adminClient.from("student_profiles").select("user_id").eq("department_id", id).is("deleted_at", null).limit(1),
      safeName ? adminClient.from("student_profiles").select("user_id").ilike("department", safeName).is("deleted_at", null).limit(1) : Promise.resolve({ data: [] as any[] }),
      safeName ? adminClient.from("teacher_class_assignments").select("id").ilike("department", safeName).limit(1) : Promise.resolve({ data: [] as any[] }),
      safeName ? adminClient.from("student_account_requests").select("id").ilike("department", safeName).limit(1) : Promise.resolve({ data: [] as any[] }),
      safeName ? adminClient.from("student_account_requests").select("id").ilike("hod_department", safeName).limit(1) : Promise.resolve({ data: [] as any[] }),
      safeName ? adminClient.from("teacher_account_requests").select("id").ilike("department", safeName).limit(1) : Promise.resolve({ data: [] as any[] }),
      safeName ? adminClient.from("teacher_account_requests").select("id").ilike("hod_department", safeName).limit(1) : Promise.resolve({ data: [] as any[] }),
      safeName ? adminClient.from("result_submissions").select("id").ilike("hod_department", safeName).limit(1) : Promise.resolve({ data: [] as any[] }),
    ]);
    const blockers: string[] = [];
    if (subjects.data?.length) blockers.push("subjects/courses");
    if (classes.data?.length) blockers.push("department classes");
    if (hodsByLink.data?.length || hodsByName.data?.length) blockers.push("HOD accounts");
    if (teachersByLink.data?.length || teachersByName.data?.length) blockers.push("teacher department assignments");
    if (studentsByLink.data?.length || studentsByName.data?.length) blockers.push("students");
    if (assignments.data?.length) blockers.push("teacher class assignments");
    if (studentReqsDept.data?.length || studentReqsHod.data?.length) blockers.push("student requests");
    if (teacherReqsDept.data?.length || teacherReqsHod.data?.length) blockers.push("teacher requests");
    if (submissions.data?.length) blockers.push("result submissions");
    if (blockers.length) {
      return jsonResponse({
        error: `Cannot delete "${dept.name}" because it still has ${blockers.join(", ")}. Remove or reassign those records first, or deactivate the department instead.`,
      }, 409, headers);
    }
    const { data: submissionByDept } = await adminClient.from("result_submissions").select("id").eq("department_id", id).limit(1);
    if (submissionByDept?.length) return jsonResponse({ error: `Cannot delete "${dept.name}" because it has result submissions. Deactivate the department instead.` }, 409, headers);
    const { error } = await adminClient.from("departments").delete().eq("id", id);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not delete department." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }
  if (body.action === "create_parent_account") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const fullName = optionalText(body.full_name, 200);
    const email = optionalText(body.email, 254)?.toLowerCase();
    const phone = optionalText(body.phone, 40);
    const isActive = body.is_active === false ? false : true;
    const password = typeof body.password === "string" ? body.password : "";
    if (!fullName || !email) return jsonResponse({ error: "Full name and email are required." }, 400, headers);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ error: "Enter a valid email address." }, 400, headers);
    if (password.length < 8) return jsonResponse({ error: "Password must be at least 8 characters." }, 400, headers);
    const { data: dupEmail } = await adminClient.from("parents").select("user_id").ilike("email", email).maybeSingle();
    if (dupEmail) return jsonResponse({ error: "This email address is already assigned to a parent account." }, 409, headers);
    const { data: created, error: cErr } = await adminClient.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName, role: "parent", phone: phone || "" } });
    if (cErr || !created?.user) { console.error("create_parent_account auth", cErr?.message); return jsonResponse({ error: cErr?.message || "Could not create parent account." }, 400, headers); }
    const { error: iErr } = await adminClient.from("parents").upsert({ user_id: created.user.id, full_name: fullName, email, phone: phone || null, is_active: isActive, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (iErr) { console.error(iErr.message); return jsonResponse({ error: "Parent auth account created but profile save failed: " + iErr.message }, 500, headers); }
    return jsonResponse({ ok: true, user_id: created.user.id }, 200, headers);
  }

  if (body.action === "set_parent_status") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const userId = typeof body.user_id === "string" ? body.user_id : "";
    const isActive = Boolean(body.is_active);
    if (!isUuid(userId)) return jsonResponse({ error: "Valid user ID is required." }, 400, headers);
    const { error } = await adminClient.from("parents").update({ is_active: isActive, updated_at: new Date().toISOString() }).eq("user_id", userId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not update parent status." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "link_parent_student") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const parentUserId = typeof body.parent_user_id === "string" ? body.parent_user_id : "";
    const studentId = optionalText(body.student_id, 80);
    const relationship = optionalText(body.relationship, 80);
    if (!isUuid(parentUserId) || !studentId) return jsonResponse({ error: "Parent and Student ID are required." }, 400, headers);
    const { data: parent } = await adminClient.from("parents").select("user_id,is_active").eq("user_id", parentUserId).maybeSingle();
    if (!parent) return jsonResponse({ error: "Parent account was not found." }, 404, headers);
    const { data: student } = await adminClient.from("student_profiles").select("user_id, student_id, full_name").eq("student_id", studentId).is("deleted_at", null).maybeSingle();
    if (!student) return jsonResponse({ error: "Student not found for that Student ID." }, 404, headers);
    const { error } = await adminClient.from("parent_student_links").upsert({ parent_user_id: parentUserId, student_user_id: student.user_id, relationship: relationship || null, is_active: true, updated_at: new Date().toISOString() }, { onConflict: "parent_user_id,student_user_id" });
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not link parent to student." }, 500, headers); }
    return jsonResponse({ ok: true, student_name: student.full_name }, 200, headers);
  }

  if (body.action === "unlink_parent_student") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const linkId = typeof body.link_id === "string" ? body.link_id : "";
    if (!isUuid(linkId)) return jsonResponse({ error: "A valid link ID is required." }, 400, headers);
    const { error } = await adminClient.from("parent_student_links").update({ is_active: false, updated_at: new Date().toISOString() }).eq("id", linkId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not unlink student." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }
  if (body.action === "remove_teacher_assignment" || body.action === "end_teacher_assignment") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const id = typeof body.assignment_id === "string" ? body.assignment_id : "";
    if (!isUuid(id)) return jsonResponse({ error: "Valid assignment ID is required." }, 400, headers);
    // Preserve history: mark inactive/ended instead of deleting.
    const now = new Date().toISOString();
    let { error } = await adminClient.from("teacher_class_assignments").update({ is_active: false, ended_at: now, updated_at: now }).eq("id", id);
    if (error) {
      // backward compatibility before hardening migration
      const del = await adminClient.from("teacher_class_assignments").delete().eq("id", id);
      error = del.error as any;
    }
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not end assignment." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "set_teacher_status") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const userId = typeof body.user_id === "string" ? body.user_id : "";
    const isActive = Boolean(body.is_active);
    if (!isUuid(userId)) return jsonResponse({ error: "Valid user ID is required." }, 400, headers);
    const patch: Record<string, unknown> = {
      is_active: isActive, status: isActive ? "active" : "inactive", updated_at: new Date().toISOString(),
    };
    if (isActive) { patch.deleted_at = null; patch.deleted_by = null; }
    const { error } = await adminClient.from("teachers").update(patch).eq("user_id", userId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not update teacher status." }, 500, headers); }
    try {
      await adminClient.auth.admin.updateUserById(userId, { ban_duration: isActive ? "none" : "876000h" });
    } catch (_) {}
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "set_hod_status") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const userId = typeof body.user_id === "string" ? body.user_id : "";
    const isActive = Boolean(body.is_active);
    if (!isUuid(userId)) return jsonResponse({ error: "Valid user ID is required." }, 400, headers);
    const { data: hod } = await adminClient.from("hods").select("user_id, department, deleted_at").eq("user_id", userId).maybeSingle();
    if (!hod) return jsonResponse({ error: "HOD account was not found." }, 404, headers);
    if (hod.deleted_at) return jsonResponse({ error: "Restore this HOD before changing status." }, 409, headers);
    if (isActive && hod.department) {
      const { data: dup } = await adminClient.from("hods").select("user_id").eq("is_active", true).ilike("department", hod.department).neq("user_id", userId).maybeSingle();
      if (dup) return jsonResponse({ error: "Another active HOD is already assigned to this department." }, 409, headers);
    }
    const { error } = await adminClient.from("hods").update({ is_active: isActive, updated_at: new Date().toISOString() }).eq("user_id", userId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not update HOD status." }, 500, headers); }
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "delete_hod_account") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const userId = typeof body.user_id === "string" ? body.user_id : "";
    if (!isUuid(userId)) return jsonResponse({ error: "A valid HOD account ID is required." }, 400, headers);
    const { data: hod } = await adminClient.from("hods").select("user_id, full_name, deleted_at").eq("user_id", userId).maybeSingle();
    if (!hod) return jsonResponse({ error: "HOD account was not found." }, 404, headers);
    if (hod.deleted_at) return jsonResponse({ ok: true, already_deleted: true }, 200, headers);
    const { error } = await adminClient.from("hods").update({ is_active: false, deleted_at: new Date().toISOString(), deleted_by: userResult.user.id, updated_at: new Date().toISOString() }).eq("user_id", userId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not delete HOD account." }, 500, headers); }
    try { await adminClient.auth.admin.updateUserById(userId, { ban_duration: "876000h" }); } catch (_) {}
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "restore_hod_account") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const userId = typeof body.user_id === "string" ? body.user_id : "";
    if (!isUuid(userId)) return jsonResponse({ error: "A valid HOD account ID is required." }, 400, headers);
    const { data: hod } = await adminClient.from("hods").select("user_id, department, deleted_at").eq("user_id", userId).maybeSingle();
    if (!hod) return jsonResponse({ error: "HOD account was not found." }, 404, headers);
    if (!hod.deleted_at) return jsonResponse({ ok: true, already_active: true }, 200, headers);
    const { data: dup } = hod.department ? await adminClient.from("hods").select("user_id").eq("is_active", true).is("deleted_at", null).ilike("department", hod.department).neq("user_id", userId).maybeSingle() : { data: null as any };
    if (dup) return jsonResponse({ error: "Another active HOD is already assigned to this department. Deactivate that assignment before restoring." }, 409, headers);
    const { error } = await adminClient.from("hods").update({ is_active: true, deleted_at: null, deleted_by: null, updated_at: new Date().toISOString() }).eq("user_id", userId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not restore HOD account." }, 500, headers); }
    try { await adminClient.auth.admin.updateUserById(userId, { ban_duration: "none" }); } catch (_) {}
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "update_hod_account") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const userId = typeof body.user_id === "string" ? body.user_id : "";
    if (!isUuid(userId)) return jsonResponse({ error: "A valid HOD account ID is required." }, 400, headers);
    const fullName = optionalText(body.full_name, 200);
    const email = optionalText(body.email, 254)?.toLowerCase();
    const staffId = optionalText(body.staff_id, 80);
    const department = optionalText(body.department, 120);
    const phone = optionalText(body.phone, 40);
    const isActive = body.is_active === false ? false : true;
    if (!fullName || !email || !department) return jsonResponse({ error: "Full name, email, and department are required." }, 400, headers);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ error: "Enter a valid email address." }, 400, headers);
    const { data: existingHod } = await adminClient.from("hods").select("user_id, deleted_at").eq("user_id", userId).maybeSingle();
    if (!existingHod) return jsonResponse({ error: "HOD account was not found." }, 404, headers);
    if (existingHod.deleted_at) return jsonResponse({ error: "Restore this HOD account before editing it." }, 409, headers);
    if (staffId) {
      const { data: dupStaff } = await adminClient.from("hods").select("user_id").eq("staff_id", staffId).neq("user_id", userId).maybeSingle();
      if (dupStaff) return jsonResponse({ error: "This staff identification number is already in use." }, 409, headers);
      const { data: dupTeacherStaff } = await adminClient.from("teachers").select("user_id").eq("staff_id", staffId).maybeSingle();
      if (dupTeacherStaff) return jsonResponse({ error: "This staff identification number is already in use." }, 409, headers);
    }
    const { data: dupEmail } = await adminClient.from("hods").select("user_id").ilike("email", email).neq("user_id", userId).maybeSingle();
    if (dupEmail) return jsonResponse({ error: "This email address is already assigned to an HOD account." }, 409, headers);
    if (isActive) {
      const { data: dupDept } = await adminClient.from("hods").select("user_id").eq("is_active", true).is("deleted_at", null).ilike("department", department).neq("user_id", userId).maybeSingle();
      if (dupDept) return jsonResponse({ error: "Another active HOD is already assigned to this department." }, 409, headers);
    }
    const departmentId = await lookupDepartmentId(department);
    let updErr = null;
    ({ error: updErr } = await adminClient.from("hods").update({ full_name: fullName, email, phone: phone || null, staff_id: staffId || null, department, department_id: departmentId, is_active: isActive, updated_at: new Date().toISOString() }).eq("user_id", userId));
    if (updErr) {
      // fallback before phone column migration
      ({ error: updErr } = await adminClient.from("hods").update({ full_name: fullName, email, staff_id: staffId || null, department, department_id: departmentId, is_active: isActive, updated_at: new Date().toISOString() }).eq("user_id", userId));
    }
    if (updErr) { console.error(updErr.message); return jsonResponse({ error: "Could not update HOD account." }, 500, headers); }
    // keep auth metadata/email in sync best-effort
    try { await adminClient.auth.admin.updateUserById(userId, { email, user_metadata: { full_name: fullName, role: "hod", department, phone: phone || "" } }); } catch (_) {}
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "update_teacher_account") {
    const staffRow = await requireAdmin();
    if (!staffRow) return jsonResponse({ error: "Not authorized." }, 403, headers);
    const userId = typeof body.user_id === "string" ? body.user_id : "";
    if (!isUuid(userId)) return jsonResponse({ error: "A valid teacher account ID is required." }, 400, headers);
    const fullName = optionalText(body.full_name, 200);
    const email = optionalText(body.email, 254)?.toLowerCase();
    const staffId = optionalText(body.staff_id, 80);
    const department = optionalText(body.department, 120);
    const phone = optionalText(body.phone, 40);
    const isActive = body.is_active === false ? false : true;
    if (!fullName || !email) return jsonResponse({ error: "Full name and email are required." }, 400, headers);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ error: "Enter a valid email address." }, 400, headers);
    if (staffId) {
      const { data: dupStaff } = await adminClient.from("teachers").select("user_id").eq("staff_id", staffId).neq("user_id", userId).maybeSingle();
      if (dupStaff) return jsonResponse({ error: "This staff identification number is already in use." }, 409, headers);
      const { data: dupHodStaff } = await adminClient.from("hods").select("user_id").eq("staff_id", staffId).maybeSingle();
      if (dupHodStaff) return jsonResponse({ error: "This staff identification number is already in use." }, 409, headers);
    }
    const { data: dupEmail } = await adminClient.from("teachers").select("user_id").ilike("email", email).neq("user_id", userId).maybeSingle();
    if (dupEmail) return jsonResponse({ error: "This email address is already assigned to a teacher account." }, 409, headers);
    const { error } = await adminClient.from("teachers").update({ full_name: fullName, email, phone: phone || null, staff_id: staffId || null, department: department || null, department_id: await lookupDepartmentId(department), is_active: isActive, status: isActive ? "active" : "inactive", updated_at: new Date().toISOString() }).eq("user_id", userId);
    if (error) { console.error(error.message); return jsonResponse({ error: "Could not update teacher account." }, 500, headers); }
    try { await adminClient.auth.admin.updateUserById(userId, { email, user_metadata: { full_name: fullName, role: "teacher", department: department || "", phone: phone || "" } }); } catch (_) {}
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (body.action === "list_deleted_students") {
    const { data, error } = await adminClient
      .from("student_profiles")
      .select("user_id, student_id, full_name, programme, current_level, form, deleted_at, deleted_by")
      .not("deleted_at", "is", null)
      .order("deleted_at", { ascending: false })
      .limit(200);
    if (error) {
      console.error("Could not list deleted students", error.code);
      return jsonResponse({ error: "Deleted students could not be loaded." }, 500, headers);
    }
    return jsonResponse({ students: data || [] }, 200, headers);
  }

  if (body.action === "restore_student") {
    const userId = typeof body.user_id === "string" ? body.user_id.trim() : "";
    if (!isUuid(userId)) {
      return jsonResponse({ error: "A valid student account ID is required." }, 400, headers);
    }
    const { error: unbanError } = await adminClient.auth.admin.updateUserById(userId, {
      ban_duration: "none",
    });
    if (unbanError) {
      console.error("Could not restore student account", unbanError.status);
      return jsonResponse({ error: "Student could not be restored. Please try again." }, 500, headers);
    }
    const { data: restored, error: profileError } = await adminClient
      .from("student_profiles")
      .update({
        deleted_at: null,
        deleted_by: null,
        deleted_reason: null,
      })
      .eq("user_id", userId)
      .select("user_id, student_id, full_name")
      .maybeSingle();
    if (profileError || !restored) {
      console.error("Could not restore student profile", profileError?.code);
      return jsonResponse({ error: "Student could not be restored. Please try again." }, 500, headers);
    }
    await adminClient.from("recycle_bin_items").delete()
      .eq("entity_type", "student_profiles").eq("entity_id", userId);
    return jsonResponse({ restored: true, student: restored }, 200, headers);
  }

  if (body.action === "permanently_delete_student") {
    const userId = typeof body.user_id === "string" ? body.user_id.trim() : "";
    if (!isUuid(userId)) {
      return jsonResponse({ error: "A valid student account ID is required." }, 400, headers);
    }
    const { data: prof, error: profErr } = await adminClient
      .from("student_profiles")
      .select("user_id, deleted_at")
      .eq("user_id", userId)
      .maybeSingle();
    if (profErr) {
      console.error("Could not load student profile", profErr.code, profErr.message);
      return jsonResponse({ error: "Student could not be permanently deleted: " + profErr.message }, 500, headers);
    }
    if (!prof || !prof.deleted_at) {
      return jsonResponse({ error: "Only deleted students can be permanently removed from here." }, 400, headers);
    }
    const { data: linkedApplications, error: linkedAppsError } = await adminClient
      .from("admission_applications")
      .select("id")
      .eq("student_user_id", userId);
    if (linkedAppsError) {
      console.error("Could not load linked admissions applications", linkedAppsError.code, linkedAppsError.message);
      return jsonResponse({ error: "Student could not be permanently deleted: " + linkedAppsError.message }, 500, headers);
    }
    for (const app of linkedApplications || []) {
      const { data: docs } = await adminClient
        .from("admission_application_documents")
        .select("object_path")
        .eq("application_id", app.id);
      const paths = (docs || []).map((d: { object_path: string }) => d.object_path).filter(Boolean);
      if (paths.length > 0) {
        const { error: removeStorageError } = await adminClient.storage
          .from(DOCUMENT_BUCKET)
          .remove(paths);
        if (removeStorageError) {
          console.error("Could not remove admission document files", removeStorageError.message);
        }
      }
      const { error: deleteAppError } = await adminClient
        .from("admission_applications")
        .delete()
        .eq("id", app.id);
      if (deleteAppError) {
        console.error("Could not delete linked admission application", deleteAppError.code, deleteAppError.message);
        return jsonResponse({ error: "Student could not be permanently deleted: " + deleteAppError.message }, 500, headers);
      }
    }
    // Remove portal rows explicitly before the Auth user (student_profiles is not FK-linked to auth.users).
    // Child rows (semesters, grades, attendance, fees, parent links, assignments, preferences) cascade from student_profiles.
    const { error: profileDeleteError } = await adminClient
      .from("student_profiles")
      .delete()
      .eq("user_id", userId);
    if (profileDeleteError) {
      console.error("Could not delete student profile", profileDeleteError.code, profileDeleteError.message);
      return jsonResponse({ error: "Student could not be permanently deleted: " + profileDeleteError.message }, 500, headers);
    }
    await adminClient.from("student_account_requests")
      .delete().eq("approved_student_user_id", userId);
    await adminClient.from("recycle_bin_items").delete()
      .eq("entity_type", "student_profiles").eq("entity_id", userId);
    const { error: authError } = await adminClient.auth.admin.deleteUser(userId);
    if (authError) {
      // If the Auth account is already gone (404) or cannot be removed after all portal
      // data is deleted, log it but do not block the permanent deletion.
      console.error("Could not delete auth user for permanently deleted student", authError.status, authError.message);
    }
    return jsonResponse({ deleted: true }, 200, headers);
  }

  if (body.action === "delete_admission_record") {
    const applicationId = typeof body.application_id === "string" ? body.application_id.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)) {
      return jsonResponse({ error: "A valid application ID is required." }, 400, headers);
    }
    const { data: docs } = await adminClient
      .from("admission_application_documents")
      .select("object_path")
      .eq("application_id", applicationId);
    const paths = (docs || []).map((d: { object_path: string }) => d.object_path).filter(Boolean);
    if (paths.length > 0) {
      const { error: removeStorageError } = await adminClient.storage
        .from(DOCUMENT_BUCKET)
        .remove(paths);
      if (removeStorageError) {
        console.error("Could not remove admission document files", removeStorageError.message);
      }
    }
    const { error: deleteAppError } = await adminClient
      .from("admission_applications")
      .delete()
      .eq("id", applicationId);
    if (deleteAppError) {
      console.error("Could not delete admission application", deleteAppError.code);
      return jsonResponse({ error: "Application record could not be deleted. Please try again." }, 500, headers);
    }
    return jsonResponse({ deleted: true }, 200, headers);
  }

  if (body.action === "delete_application_admin") {
    const applicationId = typeof body.application_id === "string" ? body.application_id.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)) {
      return jsonResponse({ error: "A valid application ID is required." }, 400, headers);
    }
    const { data: appRow, error: appRowError } = await adminClient
      .from("admission_applications")
      .select("id, student_user_id")
      .eq("id", applicationId)
      .maybeSingle();
    if (appRowError) {
      console.error("Could not load application", appRowError.code);
      return jsonResponse({ error: "Application could not be deleted. Please try again." }, 500, headers);
    }
    if (!appRow) {
      return jsonResponse({ error: "Application not found." }, 404, headers);
    }
    if (appRow.student_user_id && isUuid(appRow.student_user_id)) {
      const userId = appRow.student_user_id;
      const { data: profileRow } = await adminClient
        .from("student_profiles").select("*").eq("user_id", userId).maybeSingle();
      const { error: banError } = await adminClient.auth.admin.updateUserById(userId, {
        ban_duration: "876000h",
      });
      if (banError) {
        console.error("Could not disable student account", banError.status);
        return jsonResponse({ error: "Student could not be removed. Please try again." }, 500, headers);
      }
      const { error: profileError } = await adminClient
        .from("student_profiles")
        .update({ deleted_at: new Date().toISOString(), deleted_by: userResult.user.id })
        .eq("user_id", userId)
        .is("deleted_at", null);
      if (profileError) {
        console.error("Could not mark student as removed", profileError.code);
        return jsonResponse({ error: "Student could not be removed. Please try again." }, 500, headers);
      }
      // Also remove linked admission application records so they disappear from Applications list
      const { data: linkedApplications, error: linkedAppsError } = await adminClient
        .from("admission_applications")
        .select("id")
        .eq("student_user_id", userId);
      if (linkedAppsError) {
        console.error("Could not load linked admissions applications", linkedAppsError.code);
        return jsonResponse({ error: "Student removed but applications could not be cleared. Please refresh." }, 500, headers);
      }
      for (const app of linkedApplications || []) {
        const { data: docs } = await adminClient
          .from("admission_application_documents")
          .select("object_path")
          .eq("application_id", app.id);
        const paths = (docs || []).map((d: { object_path: string }) => d.object_path).filter(Boolean);
        if (paths.length > 0) {
          const { error: removeStorageError } = await adminClient.storage
            .from(DOCUMENT_BUCKET)
            .remove(paths);
          if (removeStorageError) {
            console.error("Could not remove admission document files", removeStorageError.message);
          }
        }
        const { error: deleteAppError } = await adminClient
          .from("admission_applications")
          .delete()
          .eq("id", app.id);
        if (deleteAppError) {
          console.error("Could not delete linked admission application", deleteAppError.code);
          return jsonResponse({ error: "Student removed but applications could not be cleared. Please refresh." }, 500, headers);
        }
      }
      if (profileRow) {
        await adminClient.from("recycle_bin_items").upsert({
          entity_type: "student_profiles",
          entity_id: userId,
          display_label: String(profileRow.full_name || profileRow.student_id || userId),
          scope_department: profileRow.department || profileRow.programme || null,
          deleted_by: userResult.user.id,
          deleted_by_role: "admin",
          deleted_by_name: "Admin",
          snapshot: profileRow,
          deleted_at: new Date().toISOString(),
        }, { onConflict: "entity_type,entity_id" });
      }
      return jsonResponse({ deleted: true }, 200, headers);
    }
    // No linked student: delete just this application and its files
    const { data: docs } = await adminClient
      .from("admission_application_documents")
      .select("object_path")
      .eq("application_id", applicationId);
    const paths = (docs || []).map((d: { object_path: string }) => d.object_path).filter(Boolean);
    if (paths.length > 0) {
      const { error: removeStorageError } = await adminClient.storage
        .from(DOCUMENT_BUCKET)
        .remove(paths);
      if (removeStorageError) {
        console.error("Could not remove admission document files", removeStorageError.message);
      }
    }
    const { error: deleteAppError } = await adminClient
      .from("admission_applications")
      .delete()
      .eq("id", applicationId);
    if (deleteAppError) {
      console.error("Could not delete admission application", deleteAppError.code);
      return jsonResponse({ error: "Application could not be deleted. Please try again." }, 500, headers);
    }
    return jsonResponse({ deleted: true }, 200, headers);
  }

  if (body.action === "get_document_url") {
    const documentId = typeof body.document_id === "string" ? body.document_id : "";
    if (!isUuid(documentId)) {
      return jsonResponse({ error: "A valid document ID is required." }, 400, headers);
    }

    const { data: document, error } = await adminClient
      .from("admission_application_documents")
      .select("object_path, original_filename")
      .eq("id", documentId)
      .maybeSingle();
    if (error) {
      console.error("Could not load document", error.code);
      return jsonResponse({ error: "The document could not be loaded." }, 500, headers);
    }
    if (!document) {
      return jsonResponse({ error: "The document was not found." }, 404, headers);
    }

    const { data: signed, error: signedError } = await adminClient.storage
      .from(DOCUMENT_BUCKET)
      .createSignedUrl(document.object_path, 300);
    if (signedError || !signed) {
      console.error("Could not create document download URL", signedError?.message);
      return jsonResponse({ error: "The document link could not be created." }, 503, headers);
    }
    return jsonResponse({
      url: signed.signedUrl,
      filename: document.original_filename,
    }, 200, headers);
  }

  return jsonResponse({ error: "Unsupported admissions action." }, 400, headers);
});
