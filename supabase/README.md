# Supabase setup

This portal uses Supabase Auth and PostgreSQL. The browser only receives the Supabase project URL and publishable key; row-level security protects student data.

## 1. Create the project

Create a Supabase project in the school-controlled account. Choose a region near the students and enable database backups appropriate to the school's retention needs.

## 2. Create the schema

Run `migrations/20261204213000_initial_student_portal.sql` in the Supabase SQL Editor. Confirm that row-level security is enabled on every table before adding data.

The migration intentionally does not insert sample or personal records. Only school-authorized staff should provision student accounts and records.

The previous demo stored the whole portal state under `ati_student_portal_demo_v1` in browser storage. Do not copy that cache into a student account without verifying the records. After the school has confirmed its backend records, clear that old key from each test browser; the new application does not use it as an account or data source.

## 3. Configure authentication

- Disable public sign-ups.
- Set a password minimum that matches the portal (currently 8 characters).
- Create each account in Supabase Auth with a school-issued password and a synthetic login email formed as `<student-id>@students.anlo.invalid`. Mark administrator-created accounts as confirmed; students do not need access to this synthetic email.
- In `student_profiles`, insert the matching Auth user's UUID as `user_id` and the official student ID as `student_id`.
- Never reuse the old four-digit demo PIN as a password. Provide students a secure password reset procedure.

The app maps the student ID to the synthetic email locally and lets Supabase Auth verify the password. Database policies use the authenticated user's UUID, not the student ID submitted by the browser.

## 4. Configure the static site

Update `supabase-config.js` with the project's URL and **publishable** key (the legacy anon key is also public when RLS is correctly configured). These values are intended to be visible in the website source.

Never put a `service_role` key, database password, or other privileged secret in this repository or any browser code. Do not enable public access to student tables to make the app work.

## 5. Add records and test access

Import verified records into the tables using the Supabase dashboard or a trusted administrative process. Use the Auth user's UUID as `user_id` on every student-owned record. Verify with two test student accounts that each can read only their own profile, grades, timetable, attendance, fees, and assignments. Confirm that unpublished grades and another student's records are not visible.

Before entering real student data, test the policies using Supabase's SQL/RLS tools and have the school approve its privacy, retention, recovery, and account-support procedures.

## Admissions workflow foundation

`migrations/20261205061500_admissions_workflow.sql` adds the separate admissions records, staff-role table, review history, yearly ID counters, activation-token records, and a private document bucket. It was applied to production on 2026-12-05 with the user's approval. The presence of all six tables, RLS on each table, four database functions, and the private bucket was verified. Provision staff Auth users explicitly in `admissions_staff`.

The staff dashboard is published at `https://theodoreweto.github.io/student-portal/admissions/staff.html`. It supports authorized staff sign-in, recording applications, searching/filtering the application queue, viewing details, and changing review status. After an application is accepted, an authorized staff member can enroll it: the server assigns the yearly `ATI-YYYY-NNNN` Student ID, creates the Supabase Auth account and matching `student_profiles` row, then displays a randomly generated temporary password once. The student can change that password after signing in; the portal enforces a minimum of 8 characters. Staff must give the credentials to the student through a private channel; the password is not emailed or saved in application records. `admissions/supabase-config.js` has its own public project URL and publishable key and is pointed at the existing production project. This enrollment feature requires `migrations/20261207123000_admissions_enrollment.sql` and an updated Edge Function deployment. Do not enter real applicant data until deployment is smoke-tested and the privacy, retention, and data-handling workflows are reviewed. The public application form and document upload interface live at `admissions/apply.html`. They submit through the same `admissions-admin` Edge Function and require migration `20261207180000_public_admissions.sql` plus the redeployed function. The staff dashboard stores its auth session in the browser tab's session storage.

The staff dashboard calls the `admissions-admin` Supabase Edge Function for writes. The initial version was deployed to production on 2026-12-05 from the Supabase Dashboard. Its gateway JWT check is disabled because the function validates bearer tokens with Supabase Auth and checks the caller's active staff record itself. Smoke tests confirmed allowed-origin preflight responses and a 401 for an unauthenticated staff action. The current local enrollment implementation requires deploying its updated source before use. The local Supabase CLI is not installed; use this command to deploy future source changes:

```text
supabase functions deploy admissions-admin
```

The function uses Supabase's server-side `SUPABASE_SERVICE_ROLE_KEY`; never copy that key into browser configuration or source control. Create staff Auth accounts through an authorized administrative process, then add their user UUID and role to `admissions_staff`. There is no public staff registration. Public pages must submit through server-side functions and must never receive direct access to private applications, documents, activation tokens, or the ID counter. Active admissions staff can read application records, while sensitive updates and enrollment actions must be handled by authorized server-side functions and recorded in the status history.

The agreed Student ID pattern is `ATI-YYYY-NNNN`, where `YYYY` is the admission year selected during approval. A database-backed counter allocates each year's sequence atomically. Student portal accounts are created only after approval and enrollment.

Activation email should go to the applicant's supplied email, or the guardian's email if the applicant has none. Because the portal's internal Auth address uses the non-deliverable `students.anlo.invalid` domain, a server-side activation flow and a school-approved email sender are required. The activation link must be single-use and expire; the student then sets a password and continues to sign in with Student ID and password.

Never put a `service_role` key, database password, email-provider secret, or other privileged secret in the repository or browser code. Do not enter real applicant data until access policies, document handling, email delivery, and the school's privacy/retention procedures have been reviewed.

## Public application intake

`admissions/apply.html`, `apply.css`, and `apply.js` provide the public application form. Applicants can attach up to six PDF, JPEG, or PNG files (10 MB each). The page never receives database credentials or direct read access to applications or documents.

How it works:

1. `submit_public_application` validates the form and calls `public.create_public_admission_application`, which inserts the application with `source = 'public'` and a short-lived hashed upload token in one transaction.
2. `prepare_public_document_upload` verifies the upload token, enforces the file type/size/count limits, and returns a Supabase Storage signed upload URL for a private object path.
3. The browser uploads directly to the private `admission-documents` bucket with that signed URL.
4. `finalize_public_document` verifies the object exists and records its metadata in `admission_application_documents`.
5. Staff open documents from the review dialog. `get_document_url` returns a five-minute signed download URL.

The upload token expires after two hours. Public actions are the only unauthenticated actions in the function; every staff or enrollment action still requires a valid staff session.

### Deploy the public intake

1. Apply `migrations/20261207180000_public_admissions.sql` in the Supabase SQL Editor.
2. Redeploy the Edge Function source:

   ```text
   supabase functions deploy admissions-admin
   ```

3. Confirm the private `admission-documents` bucket still exists with a 10 MB limit and the PDF/JPEG/PNG MIME allow-list.
4. Add the production origin to `allowedOrigins` in `supabase/functions/admissions-admin/index.ts` if the site moves from `https://theodoreweto.github.io`.

### Smoke test before taking real applications

- Submit a test application from `admissions/apply.html` with one PDF and one image. Confirm the success screen shows the reference and both documents.
- Sign in to `admissions/staff.html`, open the application, confirm the source shows **Online applicant**, and open both documents.
- Confirm an anonymous `curl` request to `admissions-admin` with an unsupported staff action returns `401`.
- Try a file over 10 MB and a `.docx` file; both must be rejected before upload.
- Try replaying an expired upload token; `prepare_public_document_upload` must return `403`.
- Delete the test application, its storage objects, and its upload-token rows after the test.

Add rate limiting or a CAPTCHA before publishing the form widely. The function includes a hidden honeypot field, but that is not a substitute for abuse protection.
