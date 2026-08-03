# AI QA Engineer Platform — Build Specification

**Version:** 1.1 (optimized for implementation)
**Type:** AI-powered QA automation, testing & quality-engineering platform
**Audience:** AI coding agent / engineering team building the MVP

---

## 1. Product Summary

An AI QA Engineer that behaves like an experienced human tester: it reads test cases, questions ambiguity, understands roles/permissions, executes tests in real browsers, explores apps with no test cases at all, investigates failures, and continuously generates new coverage.

**Primary users:** QA Engineers, Automation Engineers, QA Leads, Developers, Product Owners.

**Core value prop:** replace manual regression grind and brittle automation with an AI agent that reasons about the app the way a senior QA engineer does — not just "click and assert."

---

## 2. Problem → Solution Map

| Problem | Platform Response |
|---|---|
| Time-consuming regression testing | Autonomous test execution via Playwright |
| High-maintenance automation scripts | AI-authored, self-updating tests |
| Outdated test cases | AI test review flags stale/invalid tests before run |
| Missed permission issues | Dedicated permission-aware testing engine |
| Slow bug investigation | AI failure analysis with evidence correlation |
| Poor coverage visibility | Coverage dashboards + gap detection |
| Tester-dependent exploratory testing | Autonomous exploration agent |

---

## 3. Core Capabilities

### 3.1 AI Test Execution
- Browser automation via **Playwright**
- Element identification via **accessibility tree** (not brittle CSS/XPath selectors)
- Real user-interaction simulation (typing cadence, click, scroll, hover)
- Evidence capture: screenshots, video, Playwright trace
- Targets: web apps (MVP), mobile web (MVP), API testing (Phase 2)

### 3.2 AI Test Case Review (pre-execution gate)
Before any test runs, the AI validates it:

- **Quality checks:** missing steps, missing expected results, duplicate tests, invalid formatting
- **Ambiguity detection:** e.g. "Click Submit" when multiple Submit buttons exist → AI must halt and ask which one
- **Permission analysis:** flags role/action mismatches (e.g. "Manager" role attempting "Create Employee" when that role lacks the permission) → AI must halt and ask for confirmation, never silently proceed
- **Dependency analysis:** infers preconditions not explicitly stated (e.g. "Create Invoice" requires an existing customer, existing product, and billing access)

**Hard rules (non-negotiable):**
1. Never assume missing requirements — ask.
2. Never modify test intent without explicit user approval.
3. Any ambiguity or permission conflict blocks execution until resolved.

### 3.3 Exploratory Testing Agent
Works with zero uploaded test cases. Given a natural-language goal (e.g. *"Explore Employee Module. Find functional issues, permission issues, and validation problems."*), the agent:

1. **Discovers** the application structure (crawls/maps modules and sub-flows)
2. **Generates** test cases for what it found, in the platform's standard test-case schema
3. **Executes** the generated tests
4. **Reports** findings with evidence

### 3.4 Permission-Aware Testing
The AI holds a model of Users × Roles × Permissions × Restrictions and validates both directions:

- **Authorized access** — action should succeed for a role that has permission
- **Unauthorized access** — action should be blocked for a role that lacks permission (this is where most real security bugs are found — broken access control)

### 3.5 AI QA Copilot (chat)
A persistent, project-scoped chat that acts as a senior QA engineer with full context: modules, roles, permissions, test cases, execution history, bugs, coverage.

**Reasoning loop for every Copilot request:**
1. Analyze intent → identify objective + risk category
2. Review relevant permissions/context
3. Generate the test(s) needed
4. Execute
5. Report (issue, severity, category, evidence)

**Example Copilot request types:**
- *Testing:* "Run regression tests," "Generate checkout tests," "Create API tests"
- *Analysis:* "Why did TC-025 fail?", "Find unstable tests"
- *Security:* "Check unauthorized access," "Find privilege escalation"
- *Planning:* "Create test strategy," "Find missing coverage"

---

## 4. User Personas & Needs

| Persona | Needs |
|---|---|
| QA Engineer | Execute tests, analyze failures, generate reports |
| QA Lead | Quality metrics, coverage %, release confidence |
| Developer | Reproduction steps, logs, evidence |
| Product Owner | Requirement coverage, release-readiness signal |

---

## 5. End-to-End Workflow

```
1. Create Project        → name, URL, environment, app type, browser
2. Add Context           → project-level + module-level natural language context
3. Configure Auth        → login method + test user profiles (roles/permissions)
4. Upload Test Cases      → Excel / CSV / YAML / JSON  (or skip → go exploratory)
5. AI Review              → quality, ambiguity, permission, dependency checks
6. Execute                → Playwright workers run in isolated browser containers
7. Results & AI Analysis  → pass/fail summary, evidence, root-cause explanation
```

### 5.1 Project Fields
```
name: string
url: string
environment: enum [Development, QA, Staging, Production]
app_type: enum [Web, Mobile, API]
browser: enum [Chrome, Firefox, Edge]
```

### 5.2 Context Fields
- **Project context** — free text, e.g. domain description, key business rules
- **Module context** — free text per module, e.g. who can do what

### 5.3 Auth Setup
Supported flows: username/password, OTP, magic link, SSO, API token, custom flows.

Each project defines **test user profiles**:
```
name: string
role: string
credentials: encrypted
permissions: string[]      // explicit allow list
restrictions: string[]     // explicit deny list
```

### 5.4 Test Case Schema (required fields on import)
```
id, module, title, description, preconditions, steps,
expected_results, priority, role
```
Accepted import formats: `.xlsx`, `.csv`, `.yaml`, `.json`.

### 5.5 Execution Pipeline
```
AI Agent → Execution Queue (Redis + BullMQ) → Playwright Worker
         → Browser Container (Docker) → Application Under Test
```

### 5.6 Result Reporting
Each run produces:
- Summary counts: total / passed / failed / blocked
- Per-failure detail: expected vs. actual, evidence (screenshot, video, trace)
- AI root-cause note (e.g. "User lacks required permission" for a 403)

---

## 6. System Architecture

```
┌─────────────────────────────────────────────┐
│              Next.js Frontend                │
└───────────────────┬───────────────────────────┘
                     │
┌───────────────────▼───────────────────────────┐
│               Supabase Platform                │
│  Auth · PostgreSQL · Storage · Realtime · RLS   │
└───────────────────┬───────────────────────────┘
                     │
┌───────────────────▼───────────────────────────┐
│               AI Service Layer                 │
│  OpenAI API · Agent Framework · Copilot Engine  │
│              · Test Analyzer                    │
└───────────────────┬───────────────────────────┘
                     │
┌───────────────────▼───────────────────────────┐
│      Job Queue (Redis + BullMQ)                 │
└───────────────────┬───────────────────────────┘
                     │
┌───────────────────▼───────────────────────────┐
│   Playwright Workers (Docker browser containers)│
└───────────────────┬───────────────────────────┘
                     │
              Application Under Test
```

**Design principle:** AI reasoning, execution, and persistence are three loosely-coupled layers. The AI layer never talks to the browser directly — it only enqueues jobs and reads results back.

---

## 7. Technology Stack

| Layer | Choice |
|---|---|
| Frontend | Next.js, React, TypeScript, Tailwind CSS, Shadcn UI |
| Auth | Supabase Auth |
| Database | Supabase PostgreSQL |
| Vector store | pgvector (Supabase) — for semantic search over tests/context |
| File storage | Supabase Storage (screenshots, videos, traces) |
| Realtime | Supabase Realtime (live execution status) |
| Authorization | Supabase Row Level Security (RLS) |
| AI | OpenAI API, function calling, agent framework |
| Automation | Playwright + Docker browser workers |
| Queue | Redis + BullMQ |

---

## 8. Database Schema

```sql
-- Projects
create table projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  url text not null,
  environment text check (environment in ('Development','QA','Staging','Production')),
  app_type text check (app_type in ('Web','Mobile','API')),
  context text,
  created_by uuid references auth.users(id),
  created_at timestamptz default now()
);

-- User profiles (test personas per project, NOT platform accounts)
create table user_profiles (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete cascade,
  name text not null,
  role text not null,
  username text,
  encrypted_password text,       -- encrypted at rest, never returned in plaintext via API
  permissions text[] default '{}',
  restrictions text[] default '{}'
);

-- Test cases
create table test_cases (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete cascade,
  module text,
  title text not null,
  description text,
  preconditions text,
  steps jsonb not null,
  expected_results text,
  priority text check (priority in ('Low','Medium','High','Critical')),
  role text,
  status text default 'draft',   -- draft | reviewed | approved | flagged
  created_at timestamptz default now()
);

-- Test runs
create table test_runs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete cascade,
  started_at timestamptz default now(),
  completed_at timestamptz,
  status text default 'queued',  -- queued | running | completed | failed
  passed int default 0,
  failed int default 0,
  blocked int default 0
);

-- Test results (one row per test case per run)
create table test_results (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references test_runs(id) on delete cascade,
  test_case_id uuid references test_cases(id),
  status text check (status in ('passed','failed','blocked')),
  expected text,
  actual text,
  screenshot_url text,
  video_url text,
  trace_url text,
  ai_analysis text
);

-- AI conversations (Copilot chat history)
create table ai_conversations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete cascade,
  user_id uuid references auth.users(id),
  message text not null,
  response text,
  created_at timestamptz default now()
);
```

**RLS:** every table must have policies scoping rows to `project_id` membership; `user_profiles.encrypted_password` must never be selectable by the client role — access only via a server-side service function.

---

## 9. Security Requirements

- Encrypt all stored test-account credentials; never expose plaintext passwords to the client
- Enforce Supabase Row Level Security on every table
- Implement RBAC for platform users (separate from the in-app "test persona" roles being tested)
- Maintain audit logs for project changes, test execution, and AI actions
- Isolate each browser session in its own Docker container; destroy after run
- Sanitize/validate all AI prompts and tool outputs before execution (prevent prompt injection from app content reaching agent instructions)
- Validate and scan uploaded test-case files before parsing

---

## 10. MVP Build Order

Build in this sequence; each sprint should be independently demoable.

**Sprint 1 — Foundation**
Next.js app scaffold · Supabase project + schema + RLS · Auth · Project CRUD · Context management UI

**Sprint 2 — Test Management**
Excel/CSV/YAML/JSON upload · parser → `test_cases` rows · test repository UI · test CRUD

**Sprint 3 — Execution Engine**
Playwright worker service · Docker browser containers · Redis/BullMQ queue wiring · evidence capture → Supabase Storage · result storage

**Sprint 4 — AI Layer**
AI test review (quality/ambiguity/permission/dependency checks) · failure analysis · Copilot chat (context-aware, function-calling into project data)

**Sprint 5 — Exploratory Testing**
Application discovery/crawl agent · AI test generation from discovery · autonomous execution loop · findings report

---

## 11. Phase 2 / Phase 3 (post-MVP)

**Phase 2:** Jira integration, Azure DevOps integration, CI/CD integration, API testing, database testing, performance testing, accessibility testing, self-healing automation.

**Phase 3:** Production monitoring, AI release approval, multi-agent testing teams, enterprise dashboards.

---

## 12. Implementation Guardrails (for the coding agent)

- Frontend: Next.js. Backend infra: Supabase (Auth, Postgres, Storage, RLS).
- Keep the AI service layer, Playwright workers, and frontend as **separate, independently deployable modules** — no direct coupling.
- The AI layer communicates with execution only through the job queue, never direct browser calls.
- Every AI action that could change test intent, touch permissions, or execute against Production requires an explicit user confirmation step in the UI — do not auto-approve.
- Write modular, documented, tested code. No unexplained magic — every AI decision (why a test was flagged, why a run was blocked) must be surfaced to the user in plain language.
- Target: production-ready, secure, scalable, modular, and easy to extend toward the Phase 2/3 feature set above.
