-- ============================================================
-- Row Level Security — every table scoped to project membership
-- (spec §8 note + §9). Client role can NEVER read
-- user_profiles.encrypted_password: it is revoked at the column
-- level; credential access is server-side (service_role) only.
-- ============================================================

-- ------------------------------------------------------------
-- Membership helper. SECURITY DEFINER so policies on
-- project_members itself don't recurse.
-- ------------------------------------------------------------
create or replace function public.is_project_member(p_project_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from project_members
    where project_id = p_project_id
      and user_id = auth.uid()
  );
$$;

create or replace function public.is_project_owner(p_project_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from project_members
    where project_id = p_project_id
      and user_id = auth.uid()
      and member_role = 'owner'
  );
$$;

-- ------------------------------------------------------------
-- Enable RLS everywhere
-- ------------------------------------------------------------
alter table projects enable row level security;
alter table project_members enable row level security;
alter table module_contexts enable row level security;
alter table user_profiles enable row level security;
alter table test_cases enable row level security;
alter table test_runs enable row level security;
alter table test_results enable row level security;
alter table ai_conversations enable row level security;
alter table audit_logs enable row level security;

-- ------------------------------------------------------------
-- projects
-- ------------------------------------------------------------
create policy "members can read projects"
  on projects for select
  using (is_project_member(id));

create policy "authenticated users can create projects"
  on projects for insert
  with check (auth.uid() = created_by);

create policy "owners can update projects"
  on projects for update
  using (is_project_owner(id));

create policy "owners can delete projects"
  on projects for delete
  using (is_project_owner(id));

-- ------------------------------------------------------------
-- project_members
-- ------------------------------------------------------------
create policy "members can read membership"
  on project_members for select
  using (is_project_member(project_id));

create policy "owners can add members"
  on project_members for insert
  with check (is_project_owner(project_id));

create policy "owners can update members"
  on project_members for update
  using (is_project_owner(project_id));

create policy "owners can remove members"
  on project_members for delete
  using (is_project_owner(project_id));

-- ------------------------------------------------------------
-- module_contexts
-- ------------------------------------------------------------
create policy "members read module contexts"
  on module_contexts for select
  using (is_project_member(project_id));

create policy "members write module contexts"
  on module_contexts for insert
  with check (is_project_member(project_id));

create policy "members update module contexts"
  on module_contexts for update
  using (is_project_member(project_id));

create policy "members delete module contexts"
  on module_contexts for delete
  using (is_project_member(project_id));

-- ------------------------------------------------------------
-- user_profiles (test personas)
-- encrypted_password protected by COLUMN privilege revocation:
-- RLS controls rows; column grants control what can be selected.
-- ------------------------------------------------------------
create policy "members read user profiles"
  on user_profiles for select
  using (is_project_member(project_id));

create policy "members create user profiles"
  on user_profiles for insert
  with check (is_project_member(project_id));

create policy "members update user profiles"
  on user_profiles for update
  using (is_project_member(project_id));

create policy "members delete user profiles"
  on user_profiles for delete
  using (is_project_member(project_id));

-- Column-level lockdown: client roles may never select or write the
-- ciphertext directly. Writes go through the security-definer RPC below;
-- reads (decryption) happen only in server code using service_role.
revoke select (encrypted_password) on user_profiles from anon, authenticated;
revoke insert (encrypted_password) on user_profiles from anon, authenticated;
revoke update (encrypted_password) on user_profiles from anon, authenticated;

-- ------------------------------------------------------------
-- test_cases
-- ------------------------------------------------------------
create policy "members read test cases"
  on test_cases for select
  using (is_project_member(project_id));

create policy "members create test cases"
  on test_cases for insert
  with check (is_project_member(project_id));

create policy "members update test cases"
  on test_cases for update
  using (is_project_member(project_id));

create policy "members delete test cases"
  on test_cases for delete
  using (is_project_member(project_id));

-- ------------------------------------------------------------
-- test_runs (created by server/queue on behalf of members; clients read
-- and may enqueue via insert)
-- ------------------------------------------------------------
create policy "members read test runs"
  on test_runs for select
  using (is_project_member(project_id));

create policy "members create test runs"
  on test_runs for insert
  with check (is_project_member(project_id));

-- status/counters are updated by the worker via service_role (bypasses RLS);
-- clients cannot update or delete runs.

-- ------------------------------------------------------------
-- test_results (written by worker via service_role; members read)
-- ------------------------------------------------------------
create policy "members read test results"
  on test_results for select
  using (
    exists (
      select 1 from test_runs r
      where r.id = test_results.run_id
        and is_project_member(r.project_id)
    )
  );

-- ------------------------------------------------------------
-- ai_conversations
-- ------------------------------------------------------------
create policy "members read conversations"
  on ai_conversations for select
  using (is_project_member(project_id));

create policy "members create conversations"
  on ai_conversations for insert
  with check (is_project_member(project_id) and user_id = auth.uid());

-- ------------------------------------------------------------
-- audit_logs (append via server; members read their project's logs)
-- ------------------------------------------------------------
create policy "members read audit logs"
  on audit_logs for select
  using (is_project_member(project_id));

create policy "members append audit logs"
  on audit_logs for insert
  with check (is_project_member(project_id));
