# 06 — Operations, deployment & troubleshooting

This guide is for the developer or school IT maintainer who looks after the system after handover.

## 1. What is hosted where

| Asset | Location | How it updates |
| --- | --- | --- |
| Website (all six portals) | GitHub Pages from `https://github.com/theodoreweto/student-portal.git`, branch `main` | `git push origin main`; allow ~30–60 s for GitHub Pages CDN |
| Database, Auth, Storage | Supabase project `hnhuxbtsbzzcqujhlado` | Apply numbered SQL migrations |
| Server-side logic | Five Supabase Edge Functions | Deploy with Supabase CLI |

The Supabase CLI is linked to the project via `supabase/.temp/linked-project.json` (do not delete this file).

## 2. Deploying a change (developer checklist)

1. **Database change:** add a new numbered file `supabase/migrations/YYYYMMDDHHMMSS_description.sql`. Never edit or re-run already applied migrations; `npx supabase db push` can fail by trying to reapply old migrations, so apply individual new migrations with:

   ```bash
   npx supabase db query --remote=hnhuxbtsbzzcqujhlado --file supabase/migrations/<new-file>.sql --yes
   ```

   Keep migrations additive (add columns with `if not exists`, use `create or replace`, guard constraints with `do $$ ... $$`).

2. **Edge Function change:** edit `supabase/functions/<name>/index.ts` and deploy:

   ```bash
   npx supabase functions deploy <name> --project-ref hnhuxbtsbzzcqujhlado --no-verify-jwt --yes
   ```

   Names: `admissions-admin`, `hod-admin`, `teachers-admin`, `parents-admin`, `recycle-bin`. When you move the school to a different domain, add the new origin to `allowedOrigins` in all five functions before deploying.

3. **Frontend change:** edit the HTML/CSS/JS file, bump the `?v=` query string on changed assets in every HTML page that loads them, then:

   ```bash
   git add -A
   git commit -m "<clear description>"
   git push origin main
   ```

4. **Verify:** open the affected portal with a cache-busted URL and check both phone (≈390 px) and desktop widths for horizontal overflow and console errors. Confirm Edge Function logs in the Supabase Dashboard for any 400/403/409/500 responses.

## 3. Setting up a new school environment (from scratch)

1. Create a Supabase project in an account controlled by the school; choose a nearby region and enable daily backups.
2. Disable public sign-ups in Supabase Auth; set minimum password length to 8 characters.
3. Apply `supabase/migrations/` in chronological order (oldest first). The initial migration `20261204213000_initial_student_portal.sql` creates the core tables, RLS policies and indexes; subsequent migrations add admissions, teacher/HOD/parent portals, results workflow, recycle bin and refinement fixes.
4. Confirm RLS is enabled on every table and that the private `admission-documents` storage bucket exists with a 10 MB limit and PDF/JPEG/PNG MIME allow-list.
5. Update all six `supabase-config.js` files with the new project URL and **publishable** key. Student config also has `studentEmailDomain` (default `students.anlo.invalid`).
6. Update `allowedOrigins` in all five Edge Functions to the school's GitHub Pages domain and deploy them.
7. Create the first administrator account in Supabase Auth and insert its UUID into `public.admins` (role `admin`, `is_active = true`). There is no public admin registration.
8. Sign in to the Admin portal, then create departments, subjects, academic years/semesters and HOD accounts through the portal (HOD accounts are created by the administrator and assigned a `department_id`).
9. Publish the repository to GitHub Pages (branch `main`, root directory).
10. Smoke-test with non-real data: public application upload, enrollment and credential notice, teacher registration/approval/assignment, marks entry, HOD approval, admin publication, student and parent login, and recycle-bin restore/permanent delete. Delete test records before going live.

> **Never** commit a `service_role` key, database password, or SMTP/email secret to the repository or put it in a `supabase-config.js` file.

## 4. Day-to-day account administration

| Task | How |
| --- | --- |
| Add an administrator | Create Auth user (school email + strong password), then insert `(user_id, full_name, role, is_active)` into `public.admins`. No self-registration. |
| Add an HOD | Administrator creates the HOD account in the Admin portal and assigns one authorized department (`hods.department_id`). |
| Approve a teacher | Teacher self-registers in the Teacher portal; administrator approves (or rejects/suspends) the `teacher_account_requests` record. Only approved, active teachers can enter marks. |
| Review an application and create a student | Administrator reviews the public application and sets its status (`under_review` → `accepted`). The HOD then creates the student account directly or submits a `student_account_requests` row; when the Administrator approves the request, the backend allocates `ATI-YYYY-NNNN`, creates the student Auth account, `student_profiles` and parent account (if guardian email present), then shows the **one-time** notice with both student and parent passwords. |
| Create a student directly | HOD uses "Create student account" in the HOD portal; the same backend issues the Student ID, student Auth login, optional parent access, and shows both passwords in the one-time notice. HOD can also "Submit for admin approval instead" which creates a `student_account_requests` row for the administrator. |
| Reopen a student access notice | Admin opens the enrolled application on `/admissions/staff.html` and clicks **Student access notice** (`issue_student_credentials`). This shows the **same** one-time student password again (decrypted from the service-role-only `student_access_credentials` table) if the dialog was closed by mistake. Use **Issue new password** (`reset: true`) to deliberately replace it. Once the student changes their own password, the encrypted copy is deleted and only a new password can be issued. |
| Reissue parent credentials | Staff use `issue_parent_credentials` (`parents-admin`) to create a new parent password when a guardian needs access again; the new password is shown once. Parent plaintext passwords are not stored. |
| Reset a student or staff password | Use Supabase Auth (Dashboard → Authentication → Users) to send a password reset or set a new password via the Auth Admin API; never store plaintext passwords in a spreadsheet. Resetting a student password directly in Auth does not update the encrypted notice copy; if the notice is needed, use **Issue new password** so Auth and the notice stay in sync. |
| Change your own password | Every portal has a Password option (student settings, HOD profile, teacher profile, admin profile, parent password dialog). Requires current password where applicable; minimum 8 characters. |

## 5. Backups, privacy and retention

- Enable Supabase daily database backups; the database is the single source of truth. Browser storage only holds session tokens and preferences.
- Private admission documents live in the `admission-documents` bucket; back up Storage separately if the school requires long-semester document retention.
- Passwords are hashed by Supabase Auth. Generated passwords are displayed only in the private credential notice dialog and should be handed to the student/parent through a private channel. For student notice recovery, an AES-256-GCM encrypted copy is stored in `student_access_credentials` (service-role only, key derived from `SUPABASE_SERVICE_ROLE_KEY` + `user_id`); it is deleted as soon as the student changes their own password. Parent passwords are not stored.
- Deleting a student permanently removes linked applications, documents, profile (cascading semesters, grades, attendance, fees, parent links, assignments, preferences, timetable), account requests and recycle-bin entries, and then deletes the Auth user. Confirm with the school's retention policy before permanent deletion.
- Before widely publishing the public application form, add rate limiting or a CAPTCHA; the function currently has a hidden honeypot field only.

## 6. Troubleshooting guide

| Symptom | Likely cause | What to check / fix |
| --- | --- | --- |
| Published results do not appear for a student | Grades are attached to a semester that is not the student's current semester, or `is_published` is false | Check `student_grades` (`status = 'published'`, `is_published = true`) and `academic_semesters.is_current` for that `user_id`. Publishing through the current Edge Function sets the published semester as current automatically; migration `20261224170000_published_results_visibility.sql` backfilled existing rows. |
| Student sees "Student ID or password is incorrect" | Wrong ID/password, account deleted/banned, or no `student_profiles` row | Check Auth user `<student-id>@students.anlo.invalid`, verify `student_profiles.user_id`, and check `banned_until`. |
| Teacher cannot enter marks | Registration pending/rejected/suspended, no active `teacher_class_assignments` row, or class/subject/semester mismatch | Verify `teacher_account_requests.status = 'approved'`, `teachers.is_active = true`, and an active assignment for the exact class, subject and semester. |
| HOD cannot see a class or teacher | HOD has no `department_id`, or class/teacher belongs to a different department | Set `hods.department_id`, check `department_classes` and `teacher_class_assignments.department`. Legacy HOD rows use a department-name fallback/backfill. |
| Admin cannot publish a submission | Submission is not in `approved` status, or grades are not linked to the submission via `submission_id` | Approve the submission first (`approve_result_submission`), then call `publish_result_submission`; check `student_grades.submission_id`. |
| "Origin is not allowed" | Site served from a domain not in `allowedOrigins` | Add the origin to all five Edge Functions and redeploy. |
| Stale buttons / old UI after deployment | Browser or CDN cache | Hard-refresh, confirm `?v=` was bumped, wait ~30–60 s for GitHub Pages. Staff/HOD/teacher/parent/apply HTML pages include `no-cache` meta tags; all portals use `?v=` cache-busted scripts. |
| "student could not be permantly deleted" | Deletion previously attempted Auth user cleanup before removing dependent rows | Current `admissions-admin` (`permanently_delete_student`) and `recycle-bin` delete linked documents/profile/cascades first and treat Auth cleanup as non-blocking; redeploy if an older version is live. |
| Upload rejected | Wrong MIME type, file > 10 MB, > 6 files, or expired upload token (2 hours) | Re-open the application form and upload allowed PDF/JPEG/PNG files under 10 MB each. |
| Parent sees no results | No `parent_student_links` row, parent not linked to that student, or no published grades yet | Check `parent_student_links`, `parents` record, and `student_grades.is_published`. |
| Student access notice shows "Student login issued" instead of the original password | The student already changed their password, or the encrypted copy was retired | This is expected: a new password was generated. Share the new notice; the old password no longer works. |
| Public application submission fails with 500 | `create_public_admission_application` / `admission_public_upload_tokens` missing | Apply `supabase/migrations/20261207180000_public_admissions.sql` (already applied to the live project). |

## 7. Known technical caveats for a future maintainer

- **Duplicate index name on a fresh install:** `20261210182000_teacher_self_registration.sql` and `20261210183000_hod_department_assignment_fix.sql` both create an index named `teachers_approval_status_idx` with different definitions. The live database already has both applied; when rebuilding from scratch on a brand-new Supabase project, resolve the duplicate name (rename one of the two indexes) before running the second file.
- **Legacy `enroll_student` house fallback:** in `supabase/functions/admissions-admin/index.ts`, the `enroll_student` action reads `application.house` before the `application` variable is declared when `house` is omitted. This backend action is not currently called by the Admin UI (student accounts are created through HOD requests/direct creation); fix the declaration order before exposing that action to a user.
- **Public form rate limiting:** the public application form uses a hidden honeypot field only. Add rate limiting or a CAPTCHA before opening it to the general public.

## 8. Handover sign-off checklist

- [ ] School has administrator credentials and can sign in to `/admissions/staff.html`.
- [ ] Departments, subjects, academic years/semesters and HOD accounts are entered and verified.
- [ ] At least one test student, one approved teacher and one parent have completed the full marks → publication → student/parent visibility cycle with test data, then test records were removed.
- [ ] School understands that only administrators publish results; student and parent credentials are shared privately, and Admin can reopen the same student access notice until the student changes their password.
- [ ] School has a private procedure for distributing credential notices and a password-reset procedure for students/staff/parents.
- [ ] Supabase backups and billing/ownership are under school control.
- [ ] This documentation set and the repository are handed over with write access to the school's developer/IT contact.

Continue with [05 — End-to-end workflows](05-workflows.md) or return to the [handover index](../README.md).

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

