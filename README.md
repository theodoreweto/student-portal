# Anlo Technical Institute — Student Portal (Handover Documentation)

This repository is the complete source for the Anlo Technical Institute (ATI) school portal. It is a **static website backed by Supabase** — there is no application server to maintain and no framework build step. Every page is plain HTML, CSS and JavaScript; all privileged database work happens in Supabase Edge Functions.

## Start here

| Document | What it explains | Best for |
| --- | --- | --- |
| [01 — System overview](docs/01-system-overview.md) | What the portal does, who uses it, login addresses, plain-English glossary | School leadership, new staff, anyone taking over |
| [02 — Architecture & how it is built](docs/02-architecture.md) | Static site + Supabase Auth/Postgres/Storage/Edge Functions, request lifecycle, security boundaries, file map, deployment | Developer / IT maintainer |
| [03 — Data model & entity relationships](docs/03-data-model.md) | Every table, column, key, relationship, status values, RLS and storage | Developer / database administrator |
| [04 — Roles & permissions](docs/04-roles-and-permissions.md) | What Admin, HOD, Teacher, Student, Parent and public applicants can and cannot do | School administration, auditors |
| [05 — End-to-end workflows](docs/05-workflows.md) | Step-by-step flows and diagrams for admissions, account creation, teacher assignment, marks, publication, credentials and deletion | Everyone |
| [06 — Operations, deployment & troubleshooting](docs/06-operations-and-handover.md) | Applying migrations, deploying functions, publishing the site, adding accounts, backups, common problems and fixes | Developer / IT maintainer |

> **Original Supabase setup notes** are also kept in [supabase/README.md](supabase/README.md).

## Live portals

| Portal | URL | Who signs in |
| --- | --- | --- |
| Student portal | https://theodoreweto.github.io/student-portal/ | Students (Student ID + password) |
| Parent portal | https://theodoreweto.github.io/student-portal/parent/ | Parents/guardians (guardian email + password) |
| Admin / Admissions portal | https://theodoreweto.github.io/student-portal/admissions/staff.html | School administrators |
| Public application form | https://theodoreweto.github.io/student-portal/admissions/apply.html | Applicants (no login) |
| HOD portal | https://theodoreweto.github.io/student-portal/hod/ | Heads of Department |
| Teacher portal | https://theodoreweto.github.io/student-portal/teachers/ | Teachers |

## Quick facts for the maintainer

- **Repository:** `https://github.com/theodoreweto/student-portal.git` (branch `main`; GitHub Pages serves the root of `main`).
- **Supabase project:** `hnhuxbtsbzzcqujhlado` (`https://hnhuxbtsbzzcqujhlado.supabase.co`).
- **Frontend config:** each portal's `supabase-config.js` contains only the project URL and **publishable** key — safe to be public.
- **Secrets:** the `service_role` key and database password exist only in Supabase's Edge Function environment (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`). They must never be committed to this repo.
- **Database changes:** additive numbered SQL files in `supabase/migrations/` (never destroy existing tables or records).
- **Edge Functions:** `admissions-admin`, `hod-admin`, `teachers-admin`, `parents-admin`, `recycle-bin`.
- **Golden rules:** student accounts are created by HODs (directly or via requests approved by Admin), not by Admin directly; only administrators publish results; only published results are visible to students and parents; students belong to one department/programme class with no A/B/C divisions; no parent self-registration; passwords are hashed by Supabase Auth and shown in a private one-time notice (the Admin can reopen the same student password from the encrypted copy until the student changes it).


## Documentation

All documentation and PDFs are formatted in **12 pt Times New Roman with justified body text** and a consistent cover, table of contents, styled tables, and running headers/footers.

- Markdown docs: `docs/` (see `docs/05-workflows.md` for workflows).
- Technical handover PDF: [`docs/ATI-Student-Portal-Documentation.pdf`](docs/ATI-Student-Portal-Documentation.pdf) — executive summary, architecture, roles, data model, workflows, security, deployment, troubleshooting, and file map.
- End-user manual PDF: [`docs/ATI-Student-Portal-User-Manual.pdf`](docs/ATI-Student-Portal-User-Manual.pdf) — general rules plus **separate, self-contained sections** for the **Admin portal**, **HOD portal**, **Teachers portal**, **Student portal**, and **Parents portal** in one file.

## Semester-only model

- ATI runs **Semester 1** and **Semester 2** only. Every portal, Edge Function, API field, and database object uses semester naming (`academic_semesters`, `semester_id`, `semester_name`).
- Migration `supabase/migrations/20261226000000_semester_only.sql` converted legacy test labels/objects to semesters on the live project and is included for a clean rebuild.

## Excel result workflow

- Teachers download an official `.xlsx` template per assigned class/subject/semester (prefilled roster; Student ID/Name locked) and upload completed files.
- Template columns: `Student ID, Student Name, Class Score, Examination Score, Examination Status, Total Score, Grade`.
- `Examination Status`: `Present`, `Absent`, `Excused`, `Pending`. Present requires exam score (`0` allowed). Non-present statuses must leave exam score empty and do not get fabricated totals/grades.
- Uploads are fully validated before import (file/template/assignment/roster/duplicate/range/status/locked-row checks). Invalid files return row/student errors and no partial import.
- Workflow states include Draft, Submitted to HOD, Returned by HOD, HOD Approved, Returned by Administrator, Admin Approved, Published. Only Admin publishes; only published results are visible to students/parents.
- Teachers can review their submitted results on the **Submitted Results** page (filters by class/subject/semester/status plus per-student score detail), scoped to active assignments.
- HOD and Teacher profile pages show a profile photo and key account/assignment details; staff can change only their own photo. HODs can open any approved teacher's **read-only** profile from the Teachers page and can delete teachers in their own department (with a required reason; historical results are preserved and admins can restore the account).
- The admin Staff page has **read-only profile** buttons for every HOD and every teacher (photo, contact details, status, department overview or active assignments). Staff IDs are hidden from these views and from HOD/teacher staff lists.
- Assessment weighting and grade bands are admin-configurable in DB (`result_settings`, `result_grade_bands`).
