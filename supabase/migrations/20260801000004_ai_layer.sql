-- ============================================================
-- Sprint 4/5 EXTENSIONS (called out per spec instructions):
--  - test_reviews: persisted AI review verdicts + findings (spec §3.2)
--  - clarifications: blocking questions the AI must ask the user
--    (hard rule: never assume; execution blocked until resolved)
--  - explorations: exploratory-testing sessions (spec §3.3)
-- ============================================================

create table test_reviews (
  id uuid primary key default gen_random_uuid(),
  test_case_id uuid references test_cases(id) on delete cascade,
  project_id uuid references projects(id) on delete cascade,
  verdict text not null check (verdict in ('pass','flagged','blocked')),
  findings jsonb not null default '[]', -- [{category, severity, message, suggestion?}]
  reasoning text,                        -- plain-language explanation (spec §12: no black boxes)
  created_at timestamptz default now()
);

create table clarifications (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete cascade,
  test_case_id uuid references test_cases(id) on delete cascade,
  question text not null,
  category text not null check (category in ('ambiguity','permission','dependency','quality')),
  status text not null default 'open' check (status in ('open','answered','dismissed')),
  answer text,
  answered_by uuid references auth.users(id),
  created_at timestamptz default now(),
  answered_at timestamptz
);

create table explorations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete cascade,
  goal text not null,
  status text not null default 'queued'
    check (status in ('queued','crawling','generating','awaiting_approval','executing','completed','failed')),
  discovery jsonb,          -- crawl output: pages, elements, forms
  report text,              -- final findings report (markdown)
  run_id uuid references test_runs(id),
  created_by uuid references auth.users(id),
  created_at timestamptz default now(),
  completed_at timestamptz
);

create index idx_test_reviews_test_case on test_reviews(test_case_id);
create index idx_test_reviews_project on test_reviews(project_id);
create index idx_clarifications_project on clarifications(project_id) where status = 'open';
create index idx_explorations_project on explorations(project_id);

-- RLS
alter table test_reviews enable row level security;
alter table clarifications enable row level security;
alter table explorations enable row level security;

create policy "members read reviews" on test_reviews for select using (is_project_member(project_id));
-- reviews are written by the AI service (service_role only)

create policy "members read clarifications" on clarifications for select using (is_project_member(project_id));
create policy "members answer clarifications" on clarifications for update
  using (is_project_member(project_id)) with check (is_project_member(project_id));
-- clarifications are created by the AI service (service_role only)

create policy "members read explorations" on explorations for select using (is_project_member(project_id));
create policy "members create explorations" on explorations for insert
  with check (is_project_member(project_id) and created_by = auth.uid());
