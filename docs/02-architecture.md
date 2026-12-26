# 02 — Architecture & how it is built

## High-level architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (phone or computer)"]
    P1["Student portal<br/>index.html + app.js + supabase-client.js"]
    P2["Parent portal<br/>parent/"]
    P3["Admin / Admissions<br/>admissions/staff.html + apply.html"]
    P4["HOD portal<br/>hod/"]
    P5["Teacher portal<br/>teachers/"]
    SH["shared/<br/>ati-theme.css · ati-mobile.js<br/>ati-data-manager.js/.css"]
  end

  subgraph GitHub["GitHub Pages"]
    REPO["main branch<br/>static HTML/CSS/JS"]
  end

  subgraph Supabase["Supabase project hnhuxbtsbzzcqujhlado"]
    AUTH["Supabase Auth<br/>users, sessions, hashed passwords"]
    DB["PostgreSQL<br/>tables, RLS, triggers, RPCs"]
    STORE["Storage<br/>private admission-documents bucket"]
    FN["Deno Edge Functions<br/>admissions-admin · hod-admin<br/>teachers-admin · parents-admin · recycle-bin"]
  end

  P1 & P2 & P3 & P4 & P5 -->|"loads static files"| REPO
  P1 & P2 & P3 & P4 & P5 --> SH
  P1 -->|"RLS reads only"| DB
  P1 & P2 & P3 & P4 & P5 -->|"sign in / session"| AUTH
  P3 & P4 & P5 & P2 -->|"POST {action, ...} + bearer token"| FN
  P3 -->|"signed upload/download URL"| STORE
  FN -->|"service role: writes, Auth Admin API, notifications"| DB
  FN -->|"Auth Admin API: create/delete users, set passwords"| AUTH
  FN -->|"signed URLs"| STORE
```

## Technology stack

| Layer | Technology | Notes |
| --- | --- | --- |
| Website | HTML5, CSS3, vanilla JavaScript (ES6+) | No React/Angular/Vue, no bundler, no `npm install` to build |
| Hosting | GitHub Pages on branch `main` | Pushing to `main` publishes the site automatically (usually 30–60 s CDN lag) |
| Database | Supabase PostgreSQL | All student-owned tables have Row Level Security enabled |
| Authentication | Supabase Auth | Email + password, JWT bearer token, server-side Auth Admin API for account creation/deletion |
| Server logic | Supabase Edge Functions (Deno / TypeScript) | Five functions, each with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` injected by Supabase |
| File storage | Supabase Storage | Private `admission-documents` bucket with 10 MB limit and PDF/JPEG/PNG allow-list |
| Shared styling | `shared/ati-theme.css`, `shared/ati-mobile.js`, `shared/ati-data-manager.css/.js` | Unifies school colours, mobile drawers, stacked table cards, small edit dialogs and recycle bin UI across portals |
| Fonts / icons | Google Fonts (Inter), inline SVG | Logo: `ati-logo.jpeg` |

## Why this design

- **No server or runtime to maintain:** the school only pays for and manages the Supabase project plus a GitHub repository.
- **Safe public code:** the publishable key is designed to be public; RLS and role-checking Edge Functions protect data.
- **Role-scoped writes:** browsers never receive the `service_role` key, cannot directly insert/update grades or Auth users, and cannot bypass HOD/admin approval rules.
- **Progressive enhancement for phones:** every portal loads a small shared mobile helper that adds `data-label` attributes to table cells so tables become labelled cards below 680 px, and closes the navigation drawer after a menu item is tapped.

## Request lifecycle

### 1. Reading student-owned data (Student portal)

1. Student types Student ID (e.g. `ATI-2026-0013`) and password.
2. `supabase-client.js` turns the Student ID into `<student-id>@students.anlo.invalid` and calls `client.auth.signInWithPassword`.
3. Supabase Auth returns a JWT session; the browser stores it via the Supabase SDK (localStorage by default).
4. `loadStudentData(user)` issues parallel PostgREST `select` queries using the student's JWT for `student_profiles`, `academic_semesters`, `student_grades` (`is_published = true`), `timetable_entries`, `attendance_records`, `fee_items`, `fee_payments`, `announcements`, `announcement_reads`, `student_assignments`, `student_preferences`, and calls the `get_my_subjects_and_teachers` RPC.
5. PostgreSQL RLS checks `auth.uid()` on every query; the student's own rows only are returned. `renderGrades()` shows the grades belonging to the current semester.

### 2. Staff/HOD/Teacher/Parent actions (Edge Functions)

1. The portal signs in with `client.auth.signInWithPassword` and keeps the session in browser session storage (staff portals) or Supabase SDK storage.
2. Every call is `client.functions.invoke('<function-name>', { body: { action: '<name>', ... } })`. The Supabase SDK attaches the user's bearer token.
3. The function validates the `Origin` header against `allowedOrigins` (`https://theodoreweto.github.io`, `http://localhost:8000`, `http://127.0.0.1:8000`), reads the bearer token with `adminClient.auth.getUser(token)`, and looks up the caller's active role record (`admins`, `hods`, `teachers`, `parents`).
4. The function creates a service-role client and executes role-scoped database/Auth operations, writing audit history and notifications where required.
5. Errors are returned as JSON `{ error: "..." }` with 400/401/403/404/409/500 status codes; portals display the message to the user.

> The Edge Functions are deployed with `--no-verify-jwt` at the gateway because they verify the bearer token and role themselves inside the function. This allows the public application actions to run without a logged-in user while all other actions still require a valid session.

## Security boundaries

| Boundary | Enforced by |
| --- | --- |
| Student reads only their own profile, grades, attendance, fees, timetable, assignments, preferences | PostgreSQL RLS policies using `auth.uid() = user_id` |
| Student sees only published grades | `student_grades` RLS adds `is_published = true`; `supabase-client.js` also filters `is_published = true` |
| Parent sees only linked students' published results | `parents-admin` verifies `parent_student_links` then filters `student_grades.is_published = true` |
| Admin / HOD / Teacher role checks | Edge Functions verify the Auth JWT and the active role table before any write; portal UI hides unauthorized views but is **not** the security boundary |
| HOD department isolation | `hods.department_id` checked against target class/student/subject/department; name fallback and backfill for legacy HOD rows |
| Teacher class/subject isolation | `teacher_class_assignments` (`is_active = true`) checked on every score/profile action |
| Passwords | Only Supabase Auth handles hashing; generated passwords are returned in the notice response. For students, an AES-256-GCM encrypted copy (`student_access_credentials.encrypted_password`, key derived from `SUPABASE_SERVICE_ROLE_KEY` + `user_id`) lets Admin reopen the same notice; the table is service-role only and the row is deleted when the student changes their own password. Parent passwords are reissued (not stored). |
| Public application uploads | Short-lived (2-hour) hashed upload tokens + signed upload URLs to a private bucket; file type, size and count enforced server-side; 5-minute signed download URLs for staff |

## File map

```text
.
├── README.md                         # Handover entry point
├── docs/                             # This documentation set
├── index.html, app.js, style.css      # Student portal (interface + renderers)
├── supabase-client.js                # Student data loader, sign-in, password change
├── supabase-config.js                # Public Supabase URL + publishable key + student email domain
├── ati-logo.jpeg                     # School logo used across portals
├── admissions/
│   ├── staff.html, staff.css, staff.js # Admin / Admissions dashboard
│   ├── apply.html, apply.css, apply.js # Public admission application + document upload
│   └── supabase-config.js
├── hod/
│   ├── index.html, hod.css, hod.js     # Head of Department portal
│   └── supabase-config.js
├── teachers/
│   ├── index.html, teachers.css, teachers.js # Teacher portal
│   └── supabase-config.js
├── parent/
│   ├── index.html, parent.css, parent.js     # Parent portal
│   └── supabase-config.js
├── shared/
│   ├── ati-theme.css                  # Shared ATI purple palette + phone layout overrides
│   ├── ati-mobile.js                  # Dynamic table labels + drawer auto-close
│   ├── ati-data-manager.css/.js       # Shared record editor + recycle bin widget
├── supabase/
│   ├── README.md                      # Original setup & smoke-test notes
│   ├── .temp/linked-project.json      # Linked project ref hnhuxbtsbzzcqujhlado
│   ├── migrations/                    # Numbered additive SQL migrations
│   └── functions/
│       ├── admissions-admin/index.ts  # Admissions, enrollment, admin workflows, publication
│       ├── hod-admin/index.ts         # HOD dashboard, classes, students, teacher assignment, review
│       ├── teachers-admin/index.ts    # Teacher registration, options, scores
│       ├── parents-admin/index.ts     # Parent dashboard and published results
│       └── recycle-bin/index.ts       # Role-scoped edit/delete/recover/permanent delete
```

## Cache busting and no stale UI

Every staff/HOD/teacher/parent/apply HTML page sends `Cache-Control: no-cache, no-store, must-revalidate`, `Pragma: no-cache` and `Expires: 0`, and every portal's CSS/JS asset reference carries a `?v=YYYYMMDDHHMM` version string (the root student page relies on cache-busted scripts). When changing a frontend file, bump its `?v=` query in every HTML file that loads it. This prevents browsers from showing outdated buttons or removed controls.

Continue with [03 — Data model & entity relationships](03-data-model.md).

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

