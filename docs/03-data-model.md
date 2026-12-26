# 03 — Data model & entity relationships

The schema is built by **28 numbered additive migrations** in `supabase/migrations/` (December 2026) and contains **38 tables** in the PostgreSQL `public` schema of Supabase project `hnhuxbtsbzzcqujhlado`. Every table has **Row Level Security (RLS) enabled**. Most staff-managed tables have no policies for the public/publishable key and are reachable only through the Edge Functions using the `service_role` key. There are **no SQL views**; the only view-like object is the `get_my_subjects_and_teachers()` RPC.

## 1. Entity relationship map

```mermaid
erDiagram
    AUTH_USERS ||--o| STUDENT_PROFILES : "user_id (PK/FK)"
    AUTH_USERS ||--o| ADMISSIONS_STAFF : "user_id (PK/FK)"
    AUTH_USERS ||--o| HODS : "user_id (PK/FK)"
    AUTH_USERS ||--o| TEACHERS : "user_id (PK/FK)"
    AUTH_USERS ||--o| PARENTS : "user_id (PK/FK)"
    DEPARTMENTS ||--o{ DEPARTMENT_SUBJECTS : "department_id"
    DEPARTMENTS ||--o{ DEPARTMENT_CLASSES : "department_id"
    DEPARTMENTS ||--o| HODS : "department_id"
    DEPARTMENTS ||--o{ STUDENT_PROFILES : "department_id"
    DEPARTMENTS ||--o{ TEACHERS : "department_id"
    DEPARTMENTS ||--o{ RESULT_SUBMISSIONS : "department_id"

    STUDENT_PROFILES ||--o{ ACADEMIC_SEMESTERS : "user_id (cascade)"
    ACADEMIC_SEMESTERS ||--o{ STUDENT_GRADES : "semester_id (cascade)"
    STUDENT_PROFILES ||--o{ STUDENT_GRADES : "user_id (cascade)"
    RESULT_SUBMISSIONS ||--o{ RESULT_SUBMISSION_ITEMS : "submission_id (cascade)"
    RESULT_SUBMISSIONS ||--o{ RESULT_APPROVAL_HISTORY : "submission_id (cascade)"
    RESULT_SUBMISSIONS ||--o{ STUDENT_GRADES : "submission_id (set null)"
    RESULT_SUBMISSIONS ||--o{ RESULT_WORKFLOW_AUDIT : "optional via grade"

    TEACHERS ||--o{ TEACHER_CLASS_ASSIGNMENTS : "teacher_user_id (cascade)"
    PARENTS ||--o{ PARENT_STUDENT_LINKS : "parent_user_id (cascade)"
    STUDENT_PROFILES ||--o{ PARENT_STUDENT_LINKS : "student_user_id (cascade)"
    STUDENT_PROFILES ||--o{ TIMETABLE_ENTRIES : "user_id (cascade)"
    STUDENT_PROFILES ||--o{ ATTENDANCE_RECORDS : "user_id (cascade)"
    ACADEMIC_SEMESTERS ||--o{ ATTENDANCE_RECORDS : "semester_id (cascade)"
    STUDENT_PROFILES ||--o{ FEE_ITEMS : "user_id (cascade)"
    ACADEMIC_SEMESTERS ||--o{ FEE_ITEMS : "semester_id (set null)"
    STUDENT_PROFILES ||--o{ FEE_PAYMENTS : "user_id (cascade)"
    STUDENT_PROFILES ||--o{ ANNOUNCEMENTS : "user_id nullable (cascade)"
    ANNOUNCEMENTS ||--o{ ANNOUNCEMENT_READS : "announcement_id (cascade)"
    STUDENT_PROFILES ||--o{ ANNOUNCEMENT_READS : "user_id (cascade)"
    STUDENT_PROFILES ||--o{ STUDENT_ASSIGNMENTS : "user_id (cascade)"
    STUDENT_PROFILES ||--|| STUDENT_PREFERENCES : "user_id (cascade)"
    ADMISSION_APPLICATIONS ||--o{ ADMISSION_APPLICATION_DOCUMENTS : "application_id (cascade)"
    ADMISSION_APPLICATIONS ||--o{ ADMISSION_STATUS_EVENTS : "application_id (cascade)"
    ADMISSION_APPLICATIONS ||--o{ ADMISSION_ACTIVATION_TOKENS : "application_id (cascade)"
    ADMISSION_APPLICATIONS ||--o{ ADMISSION_PUBLIC_UPLOAD_TOKENS : "application_id (cascade)"
    ADMISSION_ID_COUNTERS }o--|| ADMISSION_APPLICATIONS : "allocates ATI-YYYY-NNNN"
```

## 2. How the core entities relate (plain English)

- **`auth.users`** (Supabase Auth, not in `public`) holds every login: administrators, HODs, teachers, students and parents. One email + hashed password per user. Role tables each use `user_id` as both a primary key and a foreign key to `auth.users(id)`, so a person's role is determined by which role table contains their UUID.
- **`student_profiles`** is the hub of the student side. Its primary key is the Auth `user_id`. One student also has a unique official `student_id` (`ATI-YYYY-NNNN`). `form` (class name, e.g. `MECH 1`) links the student to classes, teacher assignments and department classes; `department_id` / `department` link the student to their department; `guardian_email` links to parent provisioning.
- **`academic_semesters`** belongs to one student (`user_id`), has a unique `(user_id, name)`, and at most **one** row per student can have `is_current = true` (partial unique index `academic_semesters_one_current_per_semester`). This is the semester shown in the student portal's **Current Semester** tab.
- **`student_grades`** belongs to one student and one semester, unique on `(user_id, semester_id, subject)` — one row per subject per semester. `score` is a **stored generated column** = `assessment_score + examination_score` (NULL if either is missing). `assessment_max` defaults to 30 and `examination_max` to 70, with CHECK constraints enforcing range. `submission_id` points back to the `result_submissions` row that officially published the grade; `status` and `is_published` are kept in sync by trigger `trg_sync_student_grade_publication` (`is_published = true` **iff** `status = 'published'`).
- **`departments`**, **`department_subjects`** and **`department_classes`** form the school's academic structure. An HOD is authorized for one department via `hods.department_id`; a student's `form`/`department` and a teacher's `teacher_class_assignments` must fall inside that department for the HOD to see or manage them.
- **`teacher_class_assignments`** is the authorization bridge between teachers and students: a teacher can only see students and enter scores where an active assignment exists matching `class_name = student_profiles.form`, `subject`, and `semester_name = academic_semesters.name`. Partial unique index `teacher_assignment_active_unique_idx` prevents duplicate active assignments (case-insensitive, NULL-safe).
- **`parent_student_links`** connects `parents` to `student_profiles` (unique pair). Parents only get read-only access through `parents-admin`, which checks the link and then reads `student_grades` with `is_published = true`.
- **`result_submissions`** represents one teacher/HOD submission of one class + subject + semester (+ academic year). `result_submission_items` snapshots the individual student scores in that submission, `result_approval_history` logs `submitted` / `admin_approved` / `admin_rejected` / `published`, and `student_grades.submission_id` / `result_workflow_audit` carry the grade-level history. Only one `pending` submission per class/subject/semester/year is allowed (`result_submissions_one_pending_idx`).
- **`admission_applications`** holds public and staff-registered applicants. When accepted and enrolled, `admission_id_counters` allocates `ATI-YYYY-NNNN`, `complete_admission_enrollment` creates `student_profiles`, and `admission_status_events` records every status change. `admission_application_documents` lists private Storage objects; `admission_public_upload_tokens` and `admission_activation_tokens` are short-lived hashed tokens.

## 3. Table catalog

`ON DELETE` behaviour is shown where explicitly declared; otherwise PostgreSQL's default `NO ACTION` applies. `cascade` means deleting the parent deletes the child; `set null` means the child's FK column is cleared.

### 3.1 Student portal tables

| Table | Key columns & relationships | Purpose |
| --- | --- | --- |
| `student_profiles` | PK `user_id → auth.users(id) CASCADE`; UNIQUE `student_id` (`^[A-Z0-9-]{3,30}$`); FK `department_id → departments(id) SET NULL`, `deleted_by → admissions_staff(user_id) SET NULL`. `full_name`, `initials`, `admission_date`, `programme`, `current_level`, `form`, `gender`, `hometown`, `date_of_birth`, `year_of_completion`, `student_phone`, `guardian_name`, `guardian_phone`, `guardian_email`, `contact_email`, `house`, `avatar_url`, `class_rank`, `class_size`, `department`, `deleted_at`, `deleted_reason`. | Master student record; soft-deletable and recoverable from Recycle Bin. |
| `academic_semesters` | PK `id`; FK `user_id → student_profiles(user_id) CASCADE`; UNIQUE `(user_id, name)`; partial unique `(user_id) where is_current`. `name`, `week`, `total_weeks`, `average`, `aggregate`, `next_exam_date`, `is_current`. | Student's semesters; one marked current. |
| `student_grades` | PK `id`; FKs `user_id → student_profiles CASCADE`, `semester_id → academic_semesters CASCADE`, `submission_id → result_submissions SET NULL`; UNIQUE `(user_id, semester_id, subject)`. `subject`, `assessment_score`, `assessment_max` (30), `examination_score`, `examination_max` (70), `score` (generated), `grade_code`, `class_average`, `teacher_name`, `teacher_comment`, `is_published`, workflow columns (`status`, `submitted_at/by`, `reviewed_at/by`, `review_comment`, `approved_at/by`, `published_at/by`, `hod_approved_*`, `admin_approved_*`). | Official marks; only `status = 'published'` rows are visible to students/parents. |
| `timetable_entries` | PK `id`; FK `user_id → student_profiles CASCADE`; UNIQUE `(user_id, weekday, period)`. `weekday` (1–5), `period` (1–10), `starts_at`, `ends_at`, `subject`, `teacher_name`, `entry_type` (`lesson`/`break`/`closing`). | Student weekly timetable. |
| `attendance_records` | PK `id`; FKs `user_id → student_profiles CASCADE`, `semester_id → academic_semesters CASCADE`; UNIQUE `(user_id, semester_id, week_number, subject)`. `present`, `absent`. | Weekly per-subject attendance. |
| `fee_items` | PK `id`; FKs `user_id → student_profiles CASCADE`, `semester_id → academic_semesters SET NULL`. `description`, `amount`, `amount_paid`, `note`. | Fee bills and balances. |
| `fee_payments` | PK `id`; FK `user_id → student_profiles CASCADE`; UNIQUE `receipt_number`, unique nullable `provider_reference`. `amount`, `payment_method`, `status` (`pending`/`confirmed`/`failed`/`refunded`), `paid_at`. | Payment receipts; only `confirmed` payments shown in the portal. |
| `announcements` | PK `id`; FK nullable `user_id → student_profiles CASCADE` (NULL = broadcast). `category`, `title`, `body`, `source`, `published_at`. | School or student-specific notices. |
| `announcement_reads` | Composite PK `(user_id, announcement_id)`; FKs to `student_profiles CASCADE` and `announcements CASCADE`. `read_at`. | Read/unread state. |
| `student_assignments` | PK `id`; FK `user_id → student_profiles CASCADE`. `subject`, `title`, `due_at`, `status` (`pending`/`submitted`/`overdue`), `submitted_at`. | DB-driven assignment list. |
| `student_preferences` | PK `user_id → student_profiles CASCADE`. `theme` (`light`/`dark`), `notifications` JSONB, `updated_at`. | Student UI preferences. |

### 3.2 Admissions & enrollment tables

| Table | Key columns & relationships | Purpose |
| --- | --- | --- |
| `admissions_staff` | PK `user_id → auth.users(id) CASCADE`. `role` (`principal`/`admissions`), `is_active`. | Active admissions staff check via `is_active_admissions_staff()`. |
| `admission_applications` | PK `id`; UNIQUE `student_id` (`^ATI-[0-9]{4}-[0-9]{4}$`), unique nullable `student_user_id`; FKs `student_user_id → auth.users SET NULL`, `created_by`/`reviewed_by → admissions_staff SET NULL`. Applicant/guardian details, `programme_choice`, `academic_results` JSONB, `source` (`public`/`staff`), `status` (`submitted`/`under_review`/`accepted`/`rejected`/`enrolled`), `admission_year`, `house` (Axorlu/Gbordzor/Wenya/Tamakloe), `decision_notes`, `submitted_at`, `enrolled_at`. | Full application lifecycle. |
| `admission_application_documents` | PK `id`; FK `application_id → admission_applications CASCADE`; UNIQUE `object_path`. `original_filename`, `content_type` (PDF/JPEG/PNG), `size_bytes` (≤ 10 MiB). | Manifest of private Storage uploads. |
| `admission_status_events` | PK `id`; FKs `application_id → admission_applications CASCADE`, `actor_user_id → auth.users SET NULL`. `previous_status`, `new_status`, `note`. | Immutable audit trail of application decisions. |
| `admission_id_counters` | PK `admission_year`; `last_sequence` (0–9999). | Atomic `ATI-YYYY-NNNN` allocation (service-role RPC only). |
| `admission_activation_tokens` | PK `token_hash`; FKs `application_id → admission_applications CASCADE`, `user_id → auth.users CASCADE`. `expires_at`, `consumed_at`. | One-time student activation tokens. |
| `admission_public_upload_tokens` | PK `token_hash`; FK `application_id → admission_applications CASCADE`. `expires_at`. | 2-hour hashed upload authorization for public applicants. |

### 3.3 Staff, HOD, teacher & parent tables

| Table | Key columns & relationships | Purpose |
| --- | --- | --- |
| `hods` | PK `user_id → auth.users CASCADE`; UNIQUE `staff_id`; FK `department_id → departments SET NULL`, `deleted_by → auth.users SET NULL`. `full_name`, `email`, `department`, `phone`, `avatar_url`, `is_active`, `deleted_at`. Partial unique index `hods_one_active_per_department_idx` on `lower(trim(department))`. | One active HOD per department; department authorization via `department_id`. |
| `teachers` | PK `user_id → auth.users CASCADE`; UNIQUE `staff_id`; FKs `department_id → departments SET NULL`, `approved_by`/`suspended_by → auth.users SET NULL`. `full_name`, `email`, `phone`, `avatar_url`, `is_active`, `status` (`active`/`inactive`), `department`, `approval_status` (`pending`/`approved`/`rejected`/`suspended`), `registration_source`, `approved_at`, `rejected_reason`, `suspended_at`, `deleted_at`, `deleted_by`. | Teacher identity, approval state, and HOD soft-delete tracking. |
| `teacher_class_assignments` | PK `id`; FK `teacher_user_id → teachers CASCADE`; UNIQUE `(teacher_user_id, class_name, subject, semester_name)` + partial active unique index. `class_name`, `subject`, `semester_name`, `department`, `academic_year`, `programme`, `is_active`, `ended_at`. | Authorizes which classes/subjects/semesters a teacher may access. |
| `teacher_self_registrations` | PK `id`; UNIQUE + FK `user_id → auth.users CASCADE`; `reviewed_by → auth.users SET NULL`. `full_name`, `staff_id`, `email`, `phone`, `status`, `admin_note`, `reviewed_at`. | Tracks self-registration review (no department/class/subject preselection). |
| `parents` | PK `user_id → auth.users CASCADE`. `full_name`, `email`, `phone`, `is_active`. | Minimal parent account provisioned by staff, never self-registered. |
| `parent_student_links` | PK `id`; UNIQUE `(parent_user_id, student_user_id)`; FKs to `parents CASCADE` and `student_profiles CASCADE`. `relationship`, `is_active`. | Read-only parent → child access. |
| `student_access_credentials` | PK `user_id → auth.users(id) CASCADE`; `issued_by → auth.users(id) SET NULL`. `student_id`, `login_email`, `encrypted_password`, `issued_at`, `updated_at`. RLS enabled; **all privileges revoked from `anon`/`authenticated`**, service-role only. | AES-256-GCM encrypted copy of the one-time student password so Admin can reopen the same access notice after closing the dialog by mistake; deleted when the student changes their own password. |

### 3.4 Academic structure, results workflow, requests & audit

| Table | Key columns & relationships | Purpose |
| --- | --- | --- |
| `departments` | PK `id`; unique index `lower(trim(name))`. `name`, `code`, `description`, `is_active`. | Programmes/departments managed by Admin. |
| `department_subjects` | PK `id`; FK `department_id → departments CASCADE`; unique `(department_id, lower(trim(subject_name)))`. `subject_name`, `subject_code`, `subject_type` (`core`/`elective`), `is_active`. | Department subject catalogue. |
| `department_classes` | PK `id`; FK `department_id → departments CASCADE`; `created_by`/`updated_by → auth.users SET NULL`; unique `(department_id, lower(trim(name)), coalesce(trim(academic_year), ''))`. `name`, `academic_year`, `level`, `stream`, `class_level`, `capacity`, `status` (`active`/`inactive`/`archived`), `is_active`. | Programme-based classes (no A/B/C divisions). |
| `result_submissions` | PK `id`; FKs `submitted_by → auth.users CASCADE`, `department_id → departments SET NULL`, `reviewed_by`/`published_by → auth.users SET NULL`. `hod_department`, `class_name`, `subject`, `semester_name`, `academic_year`, `grade_count`, `status` (`pending`/`approved`/`rejected`/`published`), `review_comment`, `published_at`. | Class/subject/semester submission moving through approval. |
| `result_submission_items` | PK `id`; FKs `submission_id → result_submissions CASCADE`, `grade_id → student_grades SET NULL`, `user_id → auth.users CASCADE`. `student_id`, `student_name`, `assessment_score`, `examination_score`, `score`, `grade_code`. | Snapshot of scores inside a submission. |
| `result_approval_history` | PK `id`; FK `submission_id → result_submissions CASCADE`; `actor_user_id → auth.users SET NULL`. `action` (`submitted`/`admin_approved`/`admin_rejected`/`published`), `actor_role`, `comment`. | Audit of submission-level decisions. |
| `result_workflow_audit` | PK `id`; FKs `grade_id → student_grades CASCADE`, `user_id → student_profiles CASCADE`, `semester_id → academic_semesters CASCADE`, `actor_user_id → auth.users` (no action). `subject`, `action` (`draft_saved`/`submitted`/`under_review`/`rejected`/`approved`/`published`/`unpublished`), `actor_role`, `comment`. | Audit of grade-level status changes. |
| `notifications` | PK `id`; FK nullable `recipient_user_id → auth.users CASCADE`. `recipient_role` (`admin`/`hod`/`teacher`/`student`), `recipient_department`, `event_type`, `title`, `body`, `link_view`, `related_entity_type`, `related_entity_id`. | In-app role/department notifications. |
| `notification_reads` | Composite PK `(notification_id, user_id)`; FKs cascade. `read_at`. | Read tracking for notifications. |
| `teacher_account_requests` | PK `id`; FKs `requested_by → auth.users CASCADE`, `reviewed_by`/`approved_teacher_user_id → auth.users`. `hod_department`, `full_name`, `email`, `phone`, `department`, `status`, `admin_note`, `programme`, `class_name`, `subject`, `semester_name`, `academic_year`, `revision`. | HOD-initiated teacher account requests. |
| `student_account_requests` | PK `id`; FKs `requested_by → auth.users CASCADE`, `reviewed_by`/`approved_student_user_id → auth.users`. `hod_department`, student/guardian details, `department`, `programme`, `class_name`, `house`, `status`, `admin_note`, `approved_student_id`, `revision`. | HOD student requests awaiting admin approval. |
| `recycle_bin_items` | PK `id`; UNIQUE `(entity_type, entity_id)`; `deleted_by → auth.users SET NULL`. `display_label`, `scope_department`, `deleted_by_role`, `deleted_by_name`, `deleted_reason`, `snapshot` JSONB, `deleted_at`. | Soft-delete snapshots for recovery. |
| `recycle_bin_audit` | PK `id`; `actor_user_id → auth.users SET NULL`. `entity_type`, `entity_id`, `action` (`edited`/`deleted`/`recovered`/`purged`), `actor_role`, `actor_name`, `detail` JSONB. | Audit of recycle-bin edits/deletes/recoveries. |

## 4. Database functions, RPCs & triggers

| Object | Security | Purpose |
| --- | --- | --- |
| `is_active_admissions_staff()` | `SECURITY DEFINER`, granted to `authenticated` | Returns true if `auth.uid()` has an active `admissions_staff` row; used by admissions RLS. |
| `create_staff_admission_application(...)` | `SECURITY DEFINER`, `service_role` only | Inserts staff-created application + initial status event; validates house. |
| `set_admission_application_status(actor, application, new_status, note)` | `SECURITY DEFINER`, `service_role` only | Enforces allowed status transitions and writes `admission_status_events`. |
| `allocate_student_id_for_application(actor, application, year)` | `SECURITY DEFINER`, `service_role` only | Requires `accepted`, increments `admission_id_counters`, allocates unique `ATI-YYYY-NNNN`, logs event. |
| `complete_admission_enrollment(actor, application, student_user_id, house)` | `SECURITY DEFINER`, `service_role` only | Validates house, creates `student_profiles`, marks `enrolled`, logs event. |
| `create_public_admission_application(...)` | `SECURITY DEFINER`, `service_role` only | Validates input + 2-hour upload token hash, creates `source = 'public'` application and `'submitted'` event. |
| `prune_expired_admission_upload_tokens()` | `SECURITY DEFINER`, `service_role` only | Removes expired upload tokens. |
| `admin_update_admission_application(...)` | `SECURITY DEFINER`, `service_role` only | Edits application fields and syncs `student_profiles` when enrolled; validates house. |
| `sync_student_grade_publication()` + trigger `trg_sync_student_grade_publication` | `BEFORE INSERT OR UPDATE ON student_grades` | Sets `is_published = (status = 'published')`, fills `published_at` when publishing, updates `updated_at`. |
| `get_my_subjects_and_teachers()` | `SECURITY DEFINER`, granted to `authenticated` | Powers the student **My Subjects** view: joins the caller's `student_profiles.form`/department with active `teacher_class_assignments` and approved `teachers`, returning `class_name`, `subject`, `semester_name`, `teacher_name`, `teacher_email`, `department`, `academic_year`; falls back to `'Teacher not assigned'`. |

## 5. RLS policy summary

All `public.*` tables have RLS enabled. There are **no DELETE policies for `authenticated`** on any table. Direct authenticated access is limited to:

| Actor | Allowed direct access (via publishable key) |
| --- | --- |
| Student | SELECT own `student_profiles` (`deleted_at is null`), `academic_semesters`, `timetable_entries`, `attendance_records`, `fee_items`, `fee_payments`, `announcement_reads`, `student_assignments`, `student_preferences`; SELECT `announcements` where `user_id is null or user_id = auth.uid()`; SELECT `student_grades` where `user_id = auth.uid() and is_published`; UPDATE only `student_phone`, `guardian_phone`, `avatar_url` on own profile; INSERT/UPDATE own `announcement_reads` and `student_preferences`; execute `get_my_subjects_and_teachers()`. |
| Admissions staff | SELECT own `admissions_staff` row; active staff can SELECT `admission_applications`, `admission_application_documents`, `admission_status_events`. |
| Teacher | SELECT own `teachers` row **only if** `is_active = true and approval_status = 'approved'`; SELECT own `teacher_class_assignments` only when approved; UPDATE only `avatar_url` on own row. |
| HOD | SELECT own `hods` row where `is_active = true`; UPDATE only `avatar_url` on own row. |
| Parent | SELECT own `parents` row where `is_active = true` and own `parent_student_links`. |
| Everyone else | Service-role-managed tables (`departments`, `department_subjects`, `department_classes`, all `result_*`, `notifications`, `notification_reads`, `*_account_requests`, `teacher_self_registrations`, `recycle_bin_*`, counters and tokens) have RLS enabled with **no authenticated policies** and `revoke all from anon, authenticated`. |

## 6. Storage buckets

| Bucket | Visibility | Limit / types | Access |
| --- | --- | --- | --- |
| `admission-documents` | Private (`public = false`) | 10 MiB; PDF, JPEG, PNG | No direct browser policies. Public applicants get a 2-hour hashed upload token and signed URL through `admissions-admin`; staff download via 5-minute signed URLs. |
| `avatars` | Public (`public = true`) | 2 MiB; JPEG, PNG, WebP | Four `storage.objects` policies: students insert/update/delete objects under their own `auth.uid()::text` first folder; everyone can read avatars. |

Continue with [04 — Roles & permissions](04-roles-and-permissions.md).

> **Anlo Technical Institute (ATI) — Student Portal Handover Documentation**  
> Edition: 26 December 2026 · Companion PDFs: [Technical Documentation](ATI-Student-Portal-Documentation.pdf) · [User Manual](ATI-Student-Portal-User-Manual.pdf)

| Document | Audience |
| --- | --- |
| [01 — System overview (plain English)](01-system-overview.md) | School leadership, new staff, anyone taking over |
| [02 — Architecture & how it is built](02-architecture.md) | Developer / IT maintainer |
| [03 — Data model & entity relationships](03-data-model.md) | Developer / database administrator |
| [04 — Roles & permissions](04-roles-and-permissions.md) | School administration, auditors |
| [05 — End-to-end workflows](05-workflows.md) | Everyone |
| [06 — Operations, deployment & troubleshooting](06-operations-and-handover.md) | Developer / IT maintainer |

---

