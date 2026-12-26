# 05 — End-to-end workflows

This document follows the real sequence of actions through the database, Edge Functions and portals. Status values are shown exactly as stored.

## 1. Public admission → review → student account creation

```mermaid
flowchart TD
  A["Applicant fills /admissions/apply.html<br/>name, DOB, programme, guardian, uploads"] -->|"submit_public_application (public)"| B["admission_applications<br/>status = submitted<br/>source = public<br/>+ 2-hour upload token"]
  B -->|"prepare_public_document_upload<br/>finalize_public_document (public)"| C["Private bucket admission-documents<br/>+ admission_application_documents rows"]
  C --> D["Admin opens application in /admissions/staff.html"]
  D -->|"set_status: submitted → under_review"| E["status = under_review<br/>+ admission_status_events"]
  E -->|"set_status: under_review → accepted"| F["status = accepted"]
  E -->|"set_status: under_review → rejected"| X["status = rejected"]
  F --> G["HOD creates the student directly<br/>(create_student) or submits a student request<br/>(submit_student_request)"]
  G --> H["ATI-YYYY-NNNN allocated from admission_id_counters<br/>Auth student + student_profiles created"]
  H -->|"Admin approves HOD student request<br/>(or HOD creates directly)"| I["One-time credential notice<br/>Student password + Parent password<br/>(Copy / WhatsApp / Email / Print)"]
```

**Details**
- The public form validates name ≥ 2, date of birth ≤ today, programme choice, email-or-phone, email format, consent checkbox and a hidden honeypot field. Max 6 files (PDF/JPEG/PNG), ≤ 10 MB each.
- Uploads use a 32-byte random token whose SHA-256 hash is stored in `admission_public_upload_tokens` with a 2-hour expiry; staff download via 300-second signed URLs (`get_document_url`).
- Legal status transitions are enforced in SQL by `set_admission_application_status`: `submitted → under_review | rejected`; `under_review → accepted | rejected`; `accepted | rejected → under_review`. Every transition writes `admission_status_events` with actor, previous status, new status and note (≤ 2000 characters).
- **In the current UI**, once an application is reviewed, student accounts are created by the HOD (see §2 and §3); the accepted application's detail panel displays the message *"Student accounts are now created by the HOD and approved in Staff management."* House must be one of **Axorlu, Gbordzor, Wenya, Tamakloe**.
- The backend also retains direct enrollment actions (`assign_student_id`, `enroll_student`, `quick_enroll_student`): they allocate `ATI-YYYY-NNNN` from `admission_id_counters`, require `status = 'accepted'` and no existing `student_user_id`, create `<student-id>@students.anlo.invalid` in Auth with a random 10-character password, call `complete_admission_enrollment` to create `student_profiles` (deleting the Auth user on rollback), and call `issueParentAccess` when a guardian email is present. They are not wired to buttons in the Admin UI.
- `issueParentAccess` (see §6) runs automatically when `guardian_email` is present. The credential notice shows **both** the student password and the parent password in one dialog. Supabase Auth stores password hashes; an encrypted copy of the student password is kept for Admin notice recovery (§6b), while parent passwords are only returned in the response.

## 2. HOD student request → admin approval

```mermaid
flowchart LR
  H["HOD /hod/ → Students<br/>submit_student_request"] --> R["student_account_requests<br/>status = pending<br/>hod_department set"]
  R --> A["Admin /admissions/staff.html<br/>Student requests<br/>grouped by department + class<br/>filters: Department / Class / Status<br/>(default Pending)"]
  A -->|"approve_student_request"| P["admission_applications accepted<br/>allocate ATI-YYYY-NNNN<br/>Auth student + student_profiles<br/>request status = approved"]
  P --> C["One-time credential notice<br/>Student + Parent passwords"]
  A -->|"reject_student_request (reason required)"| J["request status = rejected<br/>notification to HOD"]
  J -->|"resubmit_student_request"| R
```

- HODs can only submit requests for active classes in their authorized department and one of the four valid houses; duplicate pending requests for the same name + department are rejected (409).
- Admin approval reuses `allocate_student_id_for_application` + `complete_admission_enrollment`, sets `programme`, `department`, `department_id` and optional `form` on the profile, notifies the HOD (`student_request_approved`), and issues parent access if a guardian email exists.
- Rejected requests can be corrected and resubmitted by the same HOD (`resubmit_student_request`), which increments `revision` and clears the previous admin note.

## 3. HOD direct student creation (and parent access)

```mermaid
flowchart LR
  H["HOD → Create student account"] --> V["Validate name, active dept class,<br/>emails, house, no duplicate"]
  V --> ID["allocateStudentId<br/>admission_id_counters → ATI-YYYY-NNNN"]
  ID --> Auth["Auth Admin createUser<br/>&lt;student-id&gt;@students.anlo.invalid<br/>random 10-char password"]
  Auth --> DB["student_profiles +<br/>admission_applications (enrolled) +<br/>admission_status_events +<br/>student_account_requests (approved)"]
  DB --> P["issueParentAccess if guardian_email"]
  P --> N["One-time notice: Student ID, login email,<br/>student password + parent password;<br/>admin notification student_created_by_hod"]
```

- If any step fails, `cleanup()` removes the created Auth user, application, profile and request so no half-created student remains.
- `update_student` edits department-scoped student details (mirrored to `admission_applications`), updates `current_level` when the class changes, and calls `issueParentAccess` when a new valid `guardian_email` is set.

## 4. Teacher registration, approval & assignment

```mermaid
flowchart TD
  T["Teacher self-registers at /teachers/<br/>name, email, password ≥ 8<br/>NO department/class/subject choice"] --> R["teachers: approval_status = pending, is_active = false<br/>teacher_self_registrations: pending<br/>notification to admins"]
  R -->|"Admin approves (approve_teacher_registration)"| A["teachers: approved, active<br/>teacher_self_registrations: approved<br/>notification to teacher"]
  R -->|"Admin rejects / suspends"| X["approval_status = rejected / suspended<br/>is_active = false<br/>teacher cannot enter portal"]
  A --> H["HOD: list_approved_teachers<br/>assign_teacher_subject<br/>(active dept class + dept subject)"]
  H --> AS["teacher_class_assignments<br/>department, class_name, subject,<br/>semester_name (semester), academic_year, is_active = true"]
  AS --> N["notification teacher_assigned"]
```

- One teacher account can hold multiple active assignments across different departments; the active-assignment partial unique index prevents duplicates.
- HOD assignment checks: the class must be an **active** `department_classes` row in the HOD's department; the teacher must be approved and active; the subject must exist in active `department_subjects` when a subject catalogue exists.
- `remove_teacher_assignment` (HOD) and `end_teacher_assignment` (Admin) set `is_active = false` and `ended_at = now()` instead of deleting history.
- HOD-initiated teacher requests (`teacher_account_requests`) are approved by Admin with an administrator-supplied password via `approve_teacher_request`, which also creates the Auth user and an assignment.

## 5. Excel result upload (teacher) + review/publish

- Teacher selects assigned class/subject/academic year/semester and downloads the generated `.xlsx` template (`teachers-admin` `download_result_template`). Template is prefilled from `student_profiles` (including full class, including >80 students) and includes locked Student ID/Name, Exam Status dropdown (Present/Absent/Excused/Pending), and Total/Grade formula columns.
- Teacher uploads completed `.xlsx` (`validate_result_upload` / `save_result_upload_draft` / `submit_result_upload`). Backend validates full file before import: `.xlsx`/size/safety, template context match, assignment authorization, roster match (no missing/added/duplicate IDs), score ranges from active `result_settings`, Present exam-score rule, non-present exam score must be empty, locked-row protection. Errors are returned per row/student; no partial import.
- Draft/submit creates/updates `result_upload_batches` and upserts `student_grades` with `examination_status`, `grade_code`, `source=excel_upload`, `upload_batch_id`; audit logs are written to `result_audit_logs`.
- HOD reviews batches (`hod-admin` `list_result_batches`/`review_result_batch`), returns with reason or approves (forwards to admin). Admin reviews (`admissions-admin` `list_result_batches`/`admin_review_result_batch`), returns/approves/publishes. Only admin publish sets published visibility.
- **Teacher Submitted Results page** (`teachers/index.html` → *Submitted Results*, backend `teachers-admin` `list_submitted_results`): shows submitted/returned/approved/published batches and non-draft grades only for the teacher's active class/subject/semester assignments. Teachers can filter by class, subject, semester and status, and open any group to inspect student scores, exam statuses, totals, grades, averages and HOD/Admin comments. This is read-only; corrections follow the return or correction workflow.
- Student/parent endpoints render only published rows; non-present statuses show status (no fabricated total/grade). Result slip can be printed/downloaded from portals.

## 5. Results workflow: marks → publication → student & parent visibility

This is the central academic workflow. **Only administrators publish.** Teachers cannot publish; HODs cannot publish; administrators cannot enter or edit scores.

```mermaid
sequenceDiagram
  participant T as Teacher (/teachers/)
  participant TF as teachers-admin
  participant H as HOD (/hod/)
  participant HF as hod-admin
  participant A as Admin (/admissions/staff.html)
  participant AF as admissions-admin
  participant DB as PostgreSQL + Auth

  T->>TF: save_scores / submit_scores (class, subject, semester, rows)
  TF->>DB: verify active assignment + class students<br/>ensureSemestersForStudents<br/>upsert student_grades (draft / submitted)
  Note over DB: status: draft → submitted<br/>is_published = false (trigger)
  TF-->>H: notification (via admin feeds)
  H->>HF: list_results → set_under_review → approve_results
  HF->>DB: student_grades.status = under_review → approved<br/>result_workflow_audit entries
  H->>HF: submit_results_to_admin (all rows approved)
  HF->>DB: result_submissions (pending) + result_submission_items<br/>grades → under_review + submission_id (locked)<br/>result_approval_history: submitted<br/>notification result_submission_created to admins
  A->>AF: approve_result_submission OR reject_result_submission
  alt Approved
    AF->>DB: grades → approved (admin_approved_at/by)<br/>submission → approved<br/>notification to HOD ("still unpublished")
    A->>AF: publish_result_submission
    AF->>DB: grades → published, is_published = true<br/>published semester set is_current = true<br/>submission → published<br/>notifications: HOD, assigned teachers, students
    DB-->>T: Student portal RLS now returns grades
    DB-->>H: Parent portal get_student_results returns grades
  else Rejected (comment required)
    AF->>DB: grades → rejected, submission_id cleared (unlocked)<br/>submission → rejected<br/>notification to HOD
    DB-->>T: Teacher may edit resubmitted rows
  end
```

### Grade status lifecycle

| Status | Set by | Meaning | Editable by teacher? | Visible to student/parent? |
| --- | --- | --- | --- | --- |
| `draft` | Teacher `save_scores` | Scores saved, not submitted | Yes | No |
| `submitted` | Teacher `submit_scores` | Awaiting HOD review | No (locked) | No |
| `under_review` | HOD `set_under_review`, or Admin `submit_results_to_admin` lock | Under HOD/admin review | No | No |
| `rejected` | HOD `reject_results` or Admin `reject_result_submission` | Sent back with a reason | Yes (after unlock) | No |
| `approved` | HOD `approve_results` or Admin `approve_result_submission` | Approved, awaiting publication | No | No |
| `published` | Admin `publish_result_submission` only | Officially released | No | **Yes** |

`trg_sync_student_grade_publication` guarantees `student_grades.is_published = true` **if and only if** `status = 'published'`, and sets `published_at` when publishing. Student RLS includes `user_id = auth.uid() and is_published`; `parents-admin` filters on `is_published = true`.

### Important semester rule (fixed in migration `20261224170000`)

Semesters are created per student by `ensureSemestersForStudents` when a teacher or HOD opens marks for a semester that does not yet exist. **Only one semester record per student can have `is_current = true`** (`academic_semesters_one_current_per_semester` partial unique index). When an administrator publishes a submission, `publish_result_submission` clears other current semester records and marks the **published semester** as `is_current = true` for every affected student. That makes the published results appear immediately on the student portal's **Current Semester → Academic Grades** tab. Migration `20261224170000_published_results_visibility.sql` backfilled existing published grades, submissions and current semester records. The student client also falls back to the semester with the most recently published grades if no semester is marked current.

### Rejection paths

- **HOD rejects teacher scores (`reject_results`):** comment required; grades become `rejected`, `review_comment` is stored, `result_workflow_audit` records `rejected`, and assigned active teachers receive a `result_rejected` notification with the reason. Teacher inputs unlock for `draft` and `rejected` rows only.
- **Admin rejects a submission (`reject_result_submission`):** comment required; submission becomes `rejected`, grades become `rejected`, `submission_id` is cleared (unlocking them), `result_approval_history` records `admin_rejected` and the HOD is notified.

## 6. Parent credential issuance & first login

```mermaid
flowchart LR
  S["Student enrolled / created or guardian_email updated"] --> P["issueParentAccess"]
  P --> E{"Guardian email valid?"}
  E -->|No| N["No parent account; admin sees reason"]
  E -->|Yes| X{"Existing parents row for email?"}
  X -->|Yes| U["Auth Admin updateUserById:<br/>reset 12-char password + metadata"]
  X -->|No| C["Auth Admin createUser:<br/>email_confirm = true<br/>12-char password"]
  U --> L["upsert parents + parent_student_links"]
  C --> L
  L --> O["One-time notice shows Student + Parent passwords<br/>(Copy / WhatsApp / Email / Print)"]
  O --> F["Parent signs in at /parent/<br/>must_change_password = true<br/>forced password change dialog"]
```

- Parent passwords are generated by the backend and returned **once**; no plaintext password is stored in `parents`, `student_profiles` or any other table. The student password has a service-role-only AES-256-GCM encrypted recovery copy (§6b), never plaintext.
- Admin can reissue at any time via `issue_parent_credentials`, which reuses `issueParentAccess`.
- `parents-admin` verifies active `parents` and active `parent_student_links` on every call; `get_student_results` returns only `is_published = true` grades, grouped by semester with per-semester average.

## 6b. Reopening the student access notice (Admin)

```mermaid
flowchart LR
  A["Admin opens enrolled application<br/>clicks Student access notice"] --> B["issue_student_credentials<br/>(admissions-admin, admin only)"]
  B --> C{"Encrypted copy in<br/>student_access_credentials?"}
  C -->|"Yes, reset = false"| D["AES-256-GCM decrypt with key derived<br/>from service-role key + user_id"]
  C -->|"No, or Issue new password"| E["Auth Admin sets new 10-char password<br/>upsert encrypted copy + admin notification"]
  D --> F["Student access notice dialog<br/>(same password as first issue)"]
  E --> G["Student access notice dialog<br/>(new password)"]
  F --> H["Copy / WhatsApp / Email / Print"]
  G --> H
  H --> I["Student signs in, then changes password<br/>→ encrypted copy deleted"]
```

- Admin can close the dialog by mistake and reopen the **same** password until the student changes it. Passwords shown in this notice always work for `<student-id>@students.anlo.invalid`.
- **Issue new password** sends `reset: true`, replaces the Auth password and encrypted copy, and logs a `student_credentials_issued` admin notification.
- `student_access_credentials` is service-role-only (RLS enabled, no `anon`/`authenticated` grants); plaintext never appears in the database or browser storage.
- Parent access notices remain separate: **Parent access notice** (`issue_parent_credentials`) generates a new parent password because parent plaintext is not stored.

## 7. Soft delete, Recycle Bin & permanent deletion

```mermaid
flowchart TD
  D["Admin remove_student or Data Manager delete_record"] --> B["Auth user banned 876000h<br/>student_profiles.deleted_at set<br/>recycle_bin_items snapshot saved<br/>recycle_bin_audit: deleted"]
  B --> R{"Staff chooses"}
  R -->|"restore_student / recover"| U["Auth unbanned<br/>deleted_at/by/reason cleared<br/>snapshot restored<br/>bin item removed<br/>audit: recovered"]
  R -->|"permanently_delete_student / purge"| P["Delete linked admission_applications<br/>+ their admission-documents files<br/>Delete student_profiles (DB CASCADE clears<br/>semesters, grades, attendance, fees, parent links,<br/>assignments, preferences, timetable)<br/>Delete student_account_requests<br/>Delete recycle_bin_items<br/>Best-effort auth.admin.deleteUser<br/>audit: purged"]
```

- Soft-deleted students disappear from the student portal immediately because the `student_profiles` SELECT RLS policy requires `deleted_at is null`.
- Permanent deletion deletes dependent rows **before** calling Auth `deleteUser`; Auth cleanup errors are logged but non-blocking so a lingering Auth identity never prevents the student record from being removed. Detailed error messages are returned if a database step fails.
- The shared Data Manager also supports in-place editing of whitelisted columns with `recycle_bin_audit` (`edited`) entries, and deletion/recovery/purge for its 23 supported entity types with role and department scoping.

## 8. Department / subject reference protection

Administrators edit departments and subjects through small `<dialog>` modals (Cancel/Close, backdrop and Escape close; never `window.prompt`). To avoid breaking student or result history:
- `update_department` blocks a **name change** if 13 different reference checks find HODs, teachers, students, department classes, teacher assignments, student/teacher account requests or result submissions pointing to the department (HTTP 409 listing the blocking entities).
- `delete_department` runs the same checks plus `department_subjects` and `result_submissions.department_id`; only a department with zero references can be hard-deleted.
- `update_department_subject` / `delete_department_subject` block name changes or deletion when referenced by `teacher_class_assignments`, `student_grades` or `result_submissions` — staff are told to **disable** the subject instead.

## 9. Notifications & activity feeds

`notifications` rows carry `recipient_role` (`admin`/`hod`/`teacher`/`student`), optional `recipient_user_id` or `recipient_department`, `event_type`, `title`, `body` and `link_view`. `notification_reads` tracks who has read each notice. Key events:
- `teacher_self_registration`, `teacher_registration_approved` (to admins / teacher)
- `teacher_request_approved`, `teacher_request_rejected`, `student_request_approved`, `student_request_rejected`, `student_request_resubmitted`
- `teacher_assigned`, `result_rejected` (to teachers), `result_submission_created` (to admins)
- `result_submission_approved`, `result_submission_rejected`, `result_published` (to HOD, assigned teachers and students)
- `parent_credentials_issued`, `student_credentials_issued`, `student_created_by_hod`, `student_updated_by_hod` (to admins)

Notification inserts are best-effort (logged, not fatal to the main action). The Admin dashboard also derives an activity feed from `result_approval_history`, reviewed teacher requests and admin notifications.

## 10. Login, sessions & password rules

| Portal | Login identifier | Session storage | Role check | Password change |
| --- | --- | --- | --- | --- |
| Student | Student ID → `<id>@students.anlo.invalid` | localStorage (Supabase default); 5-minute inactivity logout | RLS on own rows | `change_temporary_password` (8–128 chars) |
| Admin | Staff email | sessionStorage (tab-scoped) | `admissions_staff.is_active` on login & restore | `change_admin_password` (verify current password) |
| HOD | Staff email | localStorage | `hod-admin` `me` → active `hods` row | `change_password` (≥ 8) |
| Teacher | Email | localStorage | `teachers-admin` `me` → approved, active `teachers` row | Supabase password reset (`resetPasswordForEmail`) |
| Parent | Guardian email | localStorage | `parents-admin` `dashboard` → active `parents` row | `change_password` (verify current password, ≥ 8; forced when `must_change_password = true`) |
| Applicant | None | Non-persistent client | Public actions only | — |

All portals show/hide password fields via eye/eye-off toggles, hidden by default. Every staff/HOD/teacher/parent HTML page sends `no-cache` headers and all asset URLs carry `?v=` cache-busting versions.

Continue with [06 — Operations, deployment & troubleshooting](06-operations-and-handover.md) or return to the [handover index](../README.md).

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

