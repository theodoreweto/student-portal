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
- Require strong passwords (at least 12 characters).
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

`migrations/20261205061500_admissions_workflow.sql` adds the separate admissions records, staff-role table, review history, yearly ID counters, activation-token records, and a private document bucket. It was applied to production on 2026-12-05 with the user's approval. The presence of all six tables, RLS on each table, four database functions, and the private bucket was verified. No admissions staff account has been provisioned yet.

The staff dashboard is published at `https://theodoreweto.github.io/student-portal/admissions/staff.html`. It supports authorized staff sign-in, recording applications, searching/filtering the application queue, viewing details, changing review status, and assigning an `ATI-YYYY-NNNN` Student ID to an accepted application. `admissions/supabase-config.js` has its own public project URL and publishable key and is pointed at the existing production project. The browser assets and production-origin CORS preflight have been verified, but a successful end-to-end application save/update has not yet been confirmed; do not enter real applicant data until that smoke test and the privacy, retention, and data-handling workflows are reviewed. The public application form, document upload interface, enrollment, and account activation are still to be built. The staff dashboard stores its auth session in the browser tab's session storage.

The staff dashboard calls the `admissions-admin` Supabase Edge Function for writes. It was deployed to production on 2026-12-05 from the Supabase Dashboard. Its gateway JWT check is disabled because the function validates the bearer token with Supabase Auth and checks the caller's active staff record itself. Smoke tests confirmed an allowed local-origin preflight response and a 401 for an unauthenticated POST. The local Supabase CLI is not installed; use this command to deploy future source changes:

```text
supabase functions deploy admissions-admin
```

The function uses Supabase's server-side `SUPABASE_SERVICE_ROLE_KEY`; never copy that key into browser configuration or source control. Create staff Auth accounts through an authorized administrative process, then add their user UUID and role to `admissions_staff`. There is no public staff registration. Public pages must submit through server-side functions and must never receive direct access to private applications, documents, activation tokens, or the ID counter. Active admissions staff can read application records, while sensitive updates and enrollment actions must be handled by authorized server-side functions and recorded in the status history.

The agreed Student ID pattern is `ATI-YYYY-NNNN`, where `YYYY` is the admission year selected during approval. A database-backed counter must allocate each year's sequence atomically. Student portal accounts are created only after approval and enrollment.

Activation email should go to the applicant's supplied email, or the guardian's email if the applicant has none. Because the portal's internal Auth address uses the non-deliverable `students.anlo.invalid` domain, a server-side activation flow and a school-approved email sender are required. The activation link must be single-use and expire; the student then sets a password and continues to sign in with Student ID and password.

Never put a `service_role` key, database password, email-provider secret, or other privileged secret in the repository or browser code. Do not enter real applicant data until access policies, document handling, email delivery, and the school's privacy/retention procedures have been reviewed.
