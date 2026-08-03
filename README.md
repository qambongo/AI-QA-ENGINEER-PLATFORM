# AI QA Engineer Platform

AI-powered QA automation, testing & quality-engineering platform. See [ai-qa-platform-spec.md](ai-qa-platform-spec.md) for the full specification.

## Monorepo layout

| Path | Module | Deployable |
|---|---|---|
| `apps/web` | Next.js frontend (+ server actions / API routes) | Vercel / Node |
| `services/ai-service` | AI service layer (OpenAI, review, Copilot) — Sprint 4 | Node service |
| `services/worker` | Playwright execution workers — Sprint 3 | Docker |
| `packages/shared` | Shared types, zod schemas, queue contracts, crypto | (library) |
| `supabase/` | Database migrations, RLS policies, storage buckets | Supabase CLI |

Architecture rule (spec §6): the AI layer never talks to the browser. It enqueues jobs on Redis/BullMQ; Playwright workers consume them and write results back to Supabase.

## Prerequisites

- Node 20+, pnpm 9+
- [Supabase CLI](https://supabase.com/docs/guides/cli) (local dev)
- Docker (for `supabase start`, and for Playwright workers from Sprint 3)

## Setup

```bash
pnpm install

# 1. Start local Supabase (Postgres, Auth, Storage, Studio)
supabase start

# 2. Apply migrations
supabase db reset

# 3. Configure env
cp .env.example apps/web/.env.local
#   - fill NEXT_PUBLIC_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY from `supabase status`
#   - generate CREDENTIALS_ENCRYPTION_KEY: openssl rand -base64 32

# 4. Run the web app
pnpm dev:web   # http://localhost:3000

# 5. Execution + AI infrastructure: Redis + Playwright worker + AI service
docker compose up --build          # or, without Docker:
#   docker run -p 6379:6379 redis:7-alpine   (Redis only)
#   cd services/worker && SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... CREDENTIALS_ENCRYPTION_KEY=... pnpm dev
#   cd services/ai-service && SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... OPENAI_API_KEY=... AI_SERVICE_API_KEY=... pnpm dev
```

## AI guardrails (Sprints 4–5)

- **Review gate (spec §3.2)**: quality/ambiguity/permission/dependency checks. Permission conflicts are detected deterministically from the Users×Roles×Permissions×Restrictions model; the LLM adds semantic findings but can never un-block a deterministic conflict. Blocking findings open `clarifications` rows — affected tests stay non-executable until a human answers.
- **No silent assumptions**: every blocking finding surfaces as a clarification question in the UI.
- **No auto-approval**: the Copilot can only *propose* actions (`propose_action` tool); the UI renders an explicit Confirm button. Exploration runs require human approval of the generated tests before execution.
- **AI never touches browsers**: reviews/copilot/generation live in `services/ai-service`; crawling and execution happen in `services/worker` via BullMQ queues only.
- **Prompt-injection defense**: all content from the app under test or user files passes through `sanitizeUntrusted()` (delimiter wrapping + phrase neutralization) before reaching any prompt.

To link a hosted Supabase project later: `supabase link --project-ref <ref> && supabase db push`.

## Security model (Sprint 1)

- **RLS everywhere**: all rows scoped to `project_members` via `is_project_member()`; project creator is auto-added as owner by trigger.
- **Test-account credentials**: encrypted with AES-256-GCM (`CREDENTIALS_ENCRYPTION_KEY`) before storage. The `user_profiles.encrypted_password` column is revoked from `anon`/`authenticated` roles — even a crafted PostgREST query cannot read it. Writes go through server actions using the service-role client; plaintext is never returned to the browser.
- **Audit log**: `audit_logs` table records project changes and profile changes (`actor_type`: user | ai | system).

## Testing

```bash
pnpm test        # all workspace tests (vitest)
pnpm typecheck   # all workspace typechecks
```
