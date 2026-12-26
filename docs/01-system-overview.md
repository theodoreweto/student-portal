# 01 — System overview (plain English)

## What this system is

The Anlo Technical Institute (ATI) portal is one connected system with six entry points, all sharing the same Supabase database and user accounts. It replaces paper and spreadsheet workflows for:

1. **Admissions** — the public applies online, administrators review applications and supporting documents, and HODs create the student account (directly or by submitting a student request for administrator approval).
2. **Student records** — each student has a profile, classes/subjects, timetable, attendance, fees, assignments, announcements and results.
3. **Teaching and marking** — teachers self-register, are approved by an administrator, are assigned to department classes/subjects by their Head of Department, enter class and exam scores, and submit them for review.
4. **Results approval and publication** — marks travel through HOD review → administrator approval → administrator publication. Students and parents only ever see officially **published** results.
5. **Parent access** — a parent/guardian account is created automatically when a student is enrolled or created with a guardian email, and can only read the published results of their linked child(ren).
6. **Administration and maintenance** — administrators manage departments, subjects, HODs, academic years/semesters, classes, notifications, activity logs and a recycle bin; authorized staff can edit and permanently delete records through role-scoped tools.

## The six portals

| # | Portal | Address | Who uses it | Needs a login? |
| --- | --- | --- | --- | --- |
| 1 | Student portal | `/` | Students | Yes — Student ID + password |
| 2 | Parent portal | `/parent/` | Parents / guardians | Yes — guardian email + password (issued by the school, no self-registration) |
| 3 | Admin / Admissions | `/admissions/staff.html` | School administrators | Yes — staff email + password |
| 4 | Public application | `/admissions/apply.html` | Prospective applicants | No |
| 5 | HOD portal | `/hod/` | Heads of Department | Yes — staff email + password |
| 6 | Teacher portal | `/teachers/` | Teachers | Yes — email + password (self-registration available) |

All portals use the ATI school colours (purple `#5b3fa6` / `#34215f`, amber `#e8a020`), a fixed purple top bar, and a phone-first layout with stacked table cards so they work on mobile phones as well as computers.

## The people (roles) in one paragraph

- **Administrator** — the top authority. Reviews applications, approves teacher registrations and HOD student requests, manages departments/programmes/subjects/academic years/semesters/HOD accounts, approves and **publishes** results, and maintains logs, notifications and the recycle bin. An administrator does **not** directly add students or edit student scores.
- **Head of Department (HOD)** — responsible for one department only. Creates programme-based classes, creates students directly (or submits student requests for admin approval), views and assigns **approved** teachers to classes/subjects, manages department subjects, reviews teacher-submitted scores and submits approved results to the administrator. An HOD **never publishes** results and **cannot create teacher accounts**.
- **Teacher** — self-registers with no department/class/subject preselection; one account can be assigned across multiple departments. After administrator approval, can view only assigned classes, subjects and students, enter class score (out of 30) and exam score (out of 70), and submit marks for HOD review. Pending, rejected or suspended teachers cannot access protected features.
- **Student** — signs in with Student ID (e.g. `ATI-2026-0013`) and the password issued on enrollment/creation. Can view their profile, subjects and teachers, timetable, attendance, fees, assignments, announcements, notifications, and **published** grades. Cannot see unpublished marks or another student's data.
- **Parent / guardian** — account is created automatically by the school when a student is enrolled or created with a guardian email. Read-only; sees only officially published results of linked children. No self-registration and no manual parent account management.
- **Applicant** — fills in the public online application form and uploads supporting documents; cannot see any other applicant's data.

## Key definitions and glossary

| Semester / Concept | Meaning |
| --- | --- |
| **Student ID** | Official number in the form `ATI-YYYY-NNNN`, allocated from a database counter each admission year. Also used as the student's login name. |
| **Login email (student)** | A non-deliverable internal address `<student-id>@students.anlo.invalid` used only so Supabase Auth can authenticate the Student ID + password. Students never need to open this mailbox. |
| **Department / Programme** | e.g. Mechanical Engineering Technology. An HOD is authorized for exactly one department via `hods.department_id`. |
| **Class / Form** | Programme-based class name such as `MECH 1` or `MECH 2`. There are **no A/B/C divisions**. |
| **Academic year / Semester** | e.g. `2026/2027` and `Semester 1`. One semester is marked `is_current` per student; that is the semester shown on the student's Current Semester tab. |
| **Subject** | A department subject (e.g. English Language) that can be assigned to teachers and students. |
| **Class score (CA)** | Continuous assessment / class score, maximum 30. |
| **Exam score** | End-of-semester examination score, maximum 70. Total score = class + exam (maximum 100). |
| **Result status** | `draft` → `submitted` → `under_review` → `rejected` / `approved` → `published`. Only `published` reaches students and parents. |
| **Credential notice** | A private on-screen dialog showing the randomly generated student and parent passwords together when a student account is created. Admin can reopen the **same** student password via "Student access notice" on the application (encrypted copy in `student_access_credentials`) until the student changes their password, or issue a new one. Parent passwords are reissued via "Parent access notice". |
| **Soft delete** | A student is first marked with `deleted_at` so it can be recovered from the Recycle Bin. **Permanent deletion** removes the profile and cascading records, then deletes the Auth user. |
| **RLS** | Row Level Security — PostgreSQL rules that let a logged-in student read only their own rows, even if someone reads the database directly via the public API key. |
| **Edge Function** | Server-side TypeScript code running in Supabase Deno with a privileged service-role client. It enforces role checks and performs writes/Auth operations that the browser is not allowed to do directly. |

## Design decisions that matter to the school

1. **No server to run.** The website is static files published through GitHub Pages; Supabase hosts the database, authentication, file storage and server-side logic.
2. **Least privilege.** The browser only has the publishable key. Students can read their own published data via RLS; all staff writes and cross-role operations go through Edge Functions that validate the caller's session and role.
3. **Strict separation of duties.** Teachers enter marks, HODs review them, administrators publish them. No single teaching role can both enter and publish results.
4. **One-time secrets.** Student and parent passwords are generated by Supabase Auth Admin API and shown in a private notice dialog with Copy / WhatsApp / Email / Print actions. Supabase Auth stores only the hash. To recover a closed student notice, an AES-256-GCM encrypted copy (key derived from the service-role key, never sent to browsers) is kept in `student_access_credentials` and decrypted only for Admin; it is deleted when the student changes their own password.
5. **Additive, non-destructive database changes.** Every migration adds or adjusts objects without dropping existing school data.
6. **Mobile-first, simple navigation.** The student portal's look and feel (school-purple banner, two-column stat tiles, full-width forms, flat navigation, stacked cards) is shared by every other portal via `shared/ati-theme.css` and `shared/ati-mobile.js`.

Continue with [02 — Architecture & how it is built](02-architecture.md).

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

