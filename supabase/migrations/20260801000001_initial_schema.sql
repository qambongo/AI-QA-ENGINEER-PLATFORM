-- ============================================================
-- AI QA Engineer Platform — initial schema (spec §8)
-- Extensions to spec called out inline with "EXTENSION:" notes.
-- ============================================================

create extension if not exists vector;

-- ------------------------------------------------------------
-- Projects (spec §8, verbatim + browser field from §5.1)
-- ------------------------------------------------------------
create table projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  url text not null,
  environment text check (environment in ('Development','QA','Staging','Production')),
  app_type text check (app_type in ('Web','Mobile','API')),
  -- EXTENSION: browser is a required project field per spec §5.1 but absent from §8 DDL
  browser text check (browser in ('Chrome','Firefox','Edge')) default 'Chrome',
  context text,
  created_by uuid references auth.users(id),
  created_at timestamptz default now()
);

-- ------------------------------------------------------------
-- EXTENSION: project_members — required to implement the spec §8
-- mandate "policies scoping rows to project_id membership".
-- Creator is auto-added as 'owner' via trigger below.
-- ------------------------------------------------------------
create table project_members (
  project_id uuid references projects(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  member_role text not null default 'member' check (member_role in ('owner','member')),
  created_at timestamptz default now(),
  primary key (project_id, user_id)
);

-- ------------------------------------------------------------
-- EXTENSION: module_contexts — spec §5.2 requires per-module
-- natural-language context; §8 has no home for it.
-- ------------------------------------------------------------
create table module_contexts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete cascade,
  module_name text not null,
  context text not null default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (project_id, module_name)
);

-- ------------------------------------------------------------
-- User profiles (test personas per project, NOT platform accounts)
-- ------------------------------------------------------------
create table user_profiles (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete cascade,
  name text not null,
  role text not null,
  username text,
  encrypted_password text,       -- AES-256-GCM ciphertext; never selectable by client (see RLS migration)
  permissions text[] default '{}',
  restrictions text[] default '{}'
);

-- ------------------------------------------------------------
-- Test cases
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- Test runs
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- Test results (one row per test case per run)
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- AI conversations (Copilot chat history)
-- ------------------------------------------------------------
create table ai_conversations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete cascade,
  user_id uuid references auth.users(id),
  message text not null,
  response text,
  created_at timestamptz default now()
);

-- ------------------------------------------------------------
-- EXTENSION: audit_logs — spec §9 requires audit logs for project
-- changes, test execution and AI actions.
-- ------------------------------------------------------------
create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete cascade,
  actor_user_id uuid references auth.users(id),
  actor_type text not null default 'user' check (actor_type in ('user','ai','system')),
  action text not null,
  detail jsonb,
  created_at timestamptz default now()
);

-- ------------------------------------------------------------
-- Indexes
-- ------------------------------------------------------------
create index idx_project_members_user on project_members(user_id);
create index idx_module_contexts_project on module_contexts(project_id);
create index idx_user_profiles_project on user_profiles(project_id);
create index idx_test_cases_project on test_cases(project_id);
create index idx_test_runs_project on test_runs(project_id);
create index idx_test_results_run on test_results(run_id);
create index idx_ai_conversations_project on ai_conversations(project_id);
create index idx_audit_logs_project on audit_logs(project_id);

-- ------------------------------------------------------------
-- Trigger: creator becomes owner member automatically
-- ------------------------------------------------------------
create or replace function public.handle_new_project()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if new.created_by is not null then
    insert into project_members (project_id, user_id, member_role)
    values (new.id, new.created_by, 'owner')
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger on_project_created
  after insert on projects
  for each row execute function public.handle_new_project();

-- ------------------------------------------------------------
-- Trigger: keep module_contexts.updated_at fresh
-- ------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger module_contexts_touch
  before update on module_contexts
  for each row execute function public.touch_updated_at();
