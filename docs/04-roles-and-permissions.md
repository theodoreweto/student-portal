# 04 — Roles & permissions

The system has **six kinds of users**: Administrator, Head of Department (HOD), Teacher, Student, Parent/Guardian, and Public Applicant. A person's login lives in Supabase Auth (`auth.users`); their role is decided by which role table holds their `user_id` (`admissions_staff`, `hods`, `teachers`, `student_profiles`, `parents`). Portals hide unauthorized menus for convenience, but **the real security is enforced by PostgreSQL RLS and the Edge Functions' server-side role checks** — never by the browser UI.

## 1. Permission matrix at a glance

| Capability | Admin | HOD | Teacher | Student | Parent | Applicant |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| Sign in to own portal | ✅ | ✅ | ✅ (approved only) | ✅ (Student ID) | ✅ (issued account) | — |
| View own profile / change own password | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Apply online & upload documents | ✅ (staff-created) | — | — | — | — | ✅ |
| Review applications & change status | ✅ | — | — | — | — | — |
| Enrol an applicant into the school | ✅ | — | — | — | — | — |
| Add a student directly | ❌ (by design) | ✅ own dept | — | — | — | — |
| Submit a student request for admin approval | — | ✅ own dept | — | — | — | — |
| Approve/reject HOD student requests | ✅ | — | — | — | — | — |
| Create / edit / delete departments & subjects | ✅ | — | — | — | — | — |
| Create classes (no A/B/C divisions) | ✅ (via data manager) | ✅ own dept | — | — | — | — |
| Create / edit / suspend HOD accounts | ✅ | — | — | — | — | — |
| Create / edit / approve teachers | ✅ | ❌ view approved only | ❌ | — | — | — |
| Assign approved teachers to classes/subjects | ✅ | ✅ own dept | — | — | — | — |
| Enter / save / submit class & exam scores | ❌ (read-only) | ❌ (review only) | ✅ assigned only | — | — | — |
| Mark results under review / approve / reject | — | ✅ own dept | — | — | — | — |
| Submit approved results to admin | — | ✅ own dept | — | — | — | — |
| **Approve result submission** | ✅ | ❌ | ❌ | — | — | — |
| **Publish result submission** | ✅ **only** | ❌ | ❌ | — | — | — |
| See unpublished grades | ✅ (admin review) | ✅ own dept | ✅ own rows | ❌ | ❌ | — |
| See **published** grades | ✅ | ✅ | ✅ | ✅ own only | ✅ linked children only | — |
| View / reissue student one-time access notice | ✅ (Admin application detail) | ✅ (on create/edit) | — | — | — | — |
| Issue / reissue parent credentials | ✅ | ✅ (on create/edit) | — | — | — | — |
| View notifications / mark read | ✅ | ✅ dept-scoped | ❌ (receives) | ✅ in-app | — | — |
| Shared Data Manager (view/edit/delete records) | ✅ global | ✅ dept-scoped | ✅ assigned-scoped | — | — | — |
| Recycle bin: recover / permanently purge | ✅ global | ✅ dept-scoped | ✅ own-scoped | — | — | — |

## 2. Administrator (`admissions_staff`)

**Authentication:** email + password; `admissions/staff.js` checks `admissions_staff.is_active = true` on login and on session restore. In `admissions-admin`, all privileged actions require `Authorization: Bearer <JWT>` and an active `admissions_staff` row (via `requireAdmin()` or the global staff gate). Both `principal` and `admissions` roles are full administrators in the backend.

**What the Admin can do (grouped by menu):**
- **Overview:** dashboard statistics (HOD count, pending teacher approvals, pending/approved/rejected/published submissions, grade status counts, active teachers, unread notifications), activity feed, approval history, notifications (list / mark read / mark all read).
- **Applications & student approval:** create staff applications (`create_application`), edit applications (`admin_update_application`), set status (`set_status`: `submitted → under_review | rejected`, `under_review → accepted | rejected`, `accepted|rejected → under_review`), view/download documents via 5-minute signed URLs (`get_document_url`), delete applications (`delete_application_admin`, `delete_admission_record`), approve/reject HOD student requests (`list_student_requests`, `approve_student_request`, `reject_student_request`), issue/reissue parent credentials (`issue_parent_credentials`), and reopen or reissue the one-time student password (`issue_student_credentials`, exposed as **Student access notice** on enrolled applications; `reset: true` / "Issue new password" generates a replacement). The Admin application detail panel explicitly directs that **student accounts are created by the HOD**; the backend also retains `assign_student_id`, `enroll_student` and `quick_enroll_student` actions, but they are not exposed as buttons in the current Admin UI.
- **Students in the recycle bin:** soft-delete (`remove_student`), list (`list_deleted_students`), restore (`restore_student`), permanently delete (`permanently_delete_student`), read-only profile (`get_student_profile`). **Admins do not have an "Add Student" button or score-entry controls.**
- **Departments & subjects:** list/create/update/toggle/delete departments and subjects (`list_departments`, `create_department`, `update_department`, `set_department_status`, `delete_department`, `add_department_subject`, `update_department_subject`, `set_department_subject_status`, `delete_department_subject`). Deletion/renaming is blocked with HTTP 409 when records reference the department or subject (13 reference checks for departments; class assignments, grades and submissions for subjects).
- **Staff & access:** create/update/activate/deactivate/soft-delete/restore HOD accounts (`create_hod_account`, `update_hod_account`, `set_hod_status`, `delete_hod_account`, `restore_hod_account`), create/update/activate teachers (`create_teacher_account`, `update_teacher_account`, `set_teacher_status`), add/end teacher assignments (`add_teacher_assignment`, `end_teacher_assignment`).
- **Read-only staff profiles:** `get_staff_profile` opens a read-only profile for **every HOD and every teacher** (photo, name, email, phone, department, status, dates, department overview or active assignments). **Staff IDs are never returned or displayed** in staff profiles or staff directory tables; no edits can be made in the profile view.
- **Teacher approvals:** approve/reject/suspend self-registered teachers (`approve_teacher_registration`, `reject_teacher_registration`, `suspend_teacher_registration`), approve/reject HOD-initiated teacher requests (`list_teacher_requests`, `approve_teacher_request`, `reject_teacher_request`).
- **Result approvals (read-only scores):** `list_result_submissions`, `get_result_submission`, `approve_result_submission` (pending → approved), `reject_result_submission` (pending → rejected, comment required), `publish_result_submission` (approved → published), `list_result_approval_history`.
- **System:** shared Data Manager (`recycle-bin` function, global scope) and password change (`change_admin_password`, verifies current password).

## 3. Head of Department — HOD (`hods`)

**Authentication:** email + password; `hod-admin` looks up an active, non-deleted `hods` row and resolves `hods.department_id` (backfilling by name from `departments` when null). All reads, writes and student/teacher lists are scoped to that one department via helpers `getDeptAssignments()`, `getDeptStudents()`, `listDeptClasses()`, `inDeptClass()` and `activeClassNameAllowed()`. Cross-department operations return 403/404.

**What the HOD can do:**
- **Overview & notifications:** `me`, `dashboard`, `list_notifications`, `mark_notification_read`, `mark_all_notifications_read`, `change_password`.
- **Department classes:** `list_classes`, `create_class`, `update_class`, `set_class_status` — names must match programme classes (e.g. `MECH 1`), **A/B/C divisions are rejected**.
- **Teachers (view, assign and delete in own department):** `list_approved_teachers`, `get_teacher_profile` (read-only teacher profile: photo, name, email, phone, department, approval status and active assignments in the HOD's department; **teacher staff IDs are never returned to HODs**; no edit actions), `assign_teacher_subject`, `remove_teacher_assignment`, `delete_teacher` (department-scoped soft-delete with a required reason: deactivates the teacher, ends active assignments, bans Auth login, writes an audit entry and notifies admins; historical results are preserved and admins can restore the account). `submit_teacher_request`, `resubmit_teacher_request` and `list_teacher_requests` all explicitly return **403**: *"HOD accounts cannot create teacher accounts. Teachers register themselves and are approved by an administrator; HODs can only view approved teachers and assign them to subjects."*
- **My profile:** profile photo (upload/remove own JPG/PNG/WebP ≤ 2 MB into the `avatars` bucket) plus name, email, staff ID, phone, department, account status, member since, and department teacher/class counts. Only `avatar_url` on the HOD's own row is updatable (RLS + column-level grant).
- **Students:** `create_student` (direct creation with hashed Auth account, Student ID and one-time student + parent password notice), `update_student` (dept-scoped; changing `guardian_email` issues parent credentials), `get_student_profile`, `submit_student_request`, `resubmit_student_request`, `list_student_requests`.
- **Results review (never publication):** `list_results`, `set_under_review`, `approve_results`, `reject_results` (comment required; notifies teacher), `submit_results_to_admin` (requires all rows `approved`; creates a `result_submissions` row with `pending` status and locks the grade rows with `submission_id`). HOD transitions ignore grades already attached to a submission (`.is("submission_id", null)`). There is **no publish action** in `hod-admin`.
- **Academic options:** `get_academic_options` for class/subject/semester/year selectors.
- **Shared Data Manager:** department-scoped record viewing/editing/deletion and recycle bin.

## 4. Teacher (`teachers` + `teacher_self_registrations`)

**Authentication & approval gate:** anyone can call the public `register_teacher` action (name, email, password ≥ 8, optional phone/staff ID; **no department/class/subject selection**). This creates a pending `teachers` row (`approval_status = 'pending'`, `is_active = false`) and `teacher_self_registrations` row and notifies administrators. Every other `teachers-admin` action requires a valid JWT plus `teachers` row; pending, rejected, suspended or inactive accounts get **403** and no protected data. One teacher account can be assigned to classes across multiple departments.

**What an approved teacher can do:**
- `me`, `dashboard`, `get_academic_options` (derived from active `teacher_class_assignments`).
- `list_scores`, `save_scores` (`status = 'draft'`), `submit_scores` (`status = 'submitted'`) — only for classes/subjects/semesters in an active assignment (`assertAssignment`), and only for non-deleted students of the assigned class. Scores: class score 0–30, exam score 0–70. Grades in `submitted`, `under_review`, `approved` or `published` status are **locked** until an HOD rejects them.
- `list_result_uploads`, `get_result_upload` — own Excel upload history/batches only.
- `list_submitted_results` — read-only view of non-draft grade rows and submitted batches scoped to active `teacher_class_assignments`; returns per-class groups (status, counts, average, comments) and individual student scores for detail view.
- `get_student_profile` — read-only, only for students in assigned classes. The Teacher portal's **Students** page is class-first: it lists assigned classes (searchable by class/programme/subject), and opening a class shows that class's student roster with an in-class name/ID search.
- **My profile:** profile photo (upload/remove own JPG/PNG/WebP ≤ 2 MB into the `avatars` bucket) plus name, email, staff ID, phone, department, approval/account status, member since, and assigned classes/subjects/semesters. Only `avatar_url` on the teacher's own row is updatable (RLS + column-level grant).
- Shared Data Manager (`recycle-bin` function, scoped to own assignments and students).

## 5. Student (`student_profiles`)

**Authentication:** Student ID + password. `supabase-client.js` converts the ID to `<student-id>@students.anlo.invalid` and calls `signInWithPassword`. Session restores via `getSession()`; 5-minute inactivity triggers logout. The student portal reads directly through PostgREST with RLS — it has **no write access to grades**.

**Visible data:** own profile, `academic_semesters`, `timetable_entries`, `attendance_records`, `fee_items`, `fee_payments` (`status = 'confirmed'`), `announcements` (broadcast + own), `announcement_reads`, `student_assignments`, `student_preferences`, **My Subjects** (`get_my_subjects_and_teachers()` RPC), and `student_grades` **only where `is_published = true`**. The Current Semester tab shows the semester marked `is_current = true` (or the most recently published semester as fallback). Students can update only `student_phone`, `guardian_phone`, `avatar_url`, their preferences and announcement read status, and change their own password (`change_temporary_password` via `admissions-admin`).

## 6. Parent / Guardian (`parents` + `parent_student_links`)

**No self-registration and no manual parent account creation in the Admin UI.** A parent account is created automatically by `issueParentAccess` (in `admissions-admin` and `hod-admin`) when:
- an administrator enrols an applicant with a guardian email (`enroll_student`, `approve_student_request`),
- an HOD creates a student or updates `guardian_email` (`create_student`, `update_student`), or
- staff call `issue_parent_credentials` to reissue access.

`issueParentAccess` generates a 12-character random password, creates or resets the Auth user by guardian email, upserts `parents` and `parent_student_links` (`relationship = 'Parent / Guardian'`), and returns the plaintext password **once** in the same credential notice as the student password. A new parent has `must_change_password = true`; `parent/parent.js` forces a password change before dashboard use.

**Read-only access:** `parents-admin` exposes only `dashboard`, `get_student_results` (checks the active `parent_student_links` row, then returns `student_grades` where `is_published = true`, grouped by semester) and `change_password`.

## 6b. One-time student password notice recovery

When a student account is created (HOD direct creation, Admin approval of an HOD request, or backend enrollment actions), the generated 10-character password is saved as AES-256-GCM ciphertext in the service-role-only `student_access_credentials` table. The key is derived from `SUPABASE_SERVICE_ROLE_KEY` and the student's `user_id`, so no new secret is required and the browser never receives the key or ciphertext.

- **Student access notice** (`issue_student_credentials`, Admin `admissions-admin`): decrypts and returns the **same** password if the dialog was closed by mistake (`reissued: false`); if no copy exists (e.g. the student already changed their password) or `reset: true` is passed, it generates a new password via Supabase Auth Admin API and stores its encrypted copy (`reissued: true`). Only active admissions staff can call it.
- `change_temporary_password` (student's own password change) deletes the encrypted copy so an admin can no longer view a password the student now controls.
- Parent passwords are **not** stored; if a parent notice is lost, use **Parent access notice** (`issue_parent_credentials`) to issue a new one.

## 7. Public Applicant

`admissions/apply.html` needs no login. `submit_public_application` validates fields, checks a hidden honeypot (`website`), and returns a 2-hour upload token; `prepare_public_document_upload` and `finalize_public_document` allow up to 6 PDF/JPEG/PNG files ≤ 10 MB each into the private `admission-documents` bucket. Applicants cannot read any application data after submitting.

## 8. Recycle-bin / Shared Data Manager permissions

`shared/ati-data-manager.js` calls the `recycle-bin` Edge Function, which resolves the actor by priority (`admin` → `hod` → `teacher`) and enforces **23 entity definitions** with allowed roles, scope rules and an editable-column whitelist. Admins can manage all entities globally; HODs are limited to their department's students, grades, classes, assignments, teacher records and own requests; teachers are limited to their own assignments, assigned students' records and grades. `hods` and `admissions_staff` records are admin-only. Every `update_record`, `delete_record`, `recover` and `purge` writes an entry to `recycle_bin_audit`.

Continue with [05 — End-to-end workflows](05-workflows.md).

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

