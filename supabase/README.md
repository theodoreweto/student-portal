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

## Planned admissions and administration

The student portal does not allow public account creation. A future admissions workflow should store applications separately from enrolled-student profiles. After an authorized staff member approves an application and assigns an official Student ID, a trusted server-side administrative process can create the Auth account and linked profile. Keep any privileged Supabase key on that server; never expose it in the student portal or a public application form.
