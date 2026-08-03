-- ============================================================
-- Explicit table grants. RLS remains the row-level authority;
-- these grants only re-establish the standard Supabase client
-- privileges that were missing for migration-created tables.
-- user_profiles gets COLUMN-LEVEL select grants so that
-- encrypted_password stays unreadable by client roles.
-- ============================================================

grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on
  projects, project_members, module_contexts, test_cases,
  test_runs, test_results, ai_conversations, audit_logs,
  test_reviews, clarifications, explorations
to authenticated;

-- anon needs nothing beyond what RLS would deny anyway; grant select only
grant select on
  projects, project_members, module_contexts, test_cases,
  test_runs, test_results, ai_conversations, audit_logs,
  test_reviews, clarifications, explorations
to anon;

grant all on all tables in schema public to service_role;

-- user_profiles: column-level select (everything EXCEPT encrypted_password);
-- full row writes go through the service role only for the password column.
grant select (id, project_id, name, role, username, permissions, restrictions)
  on user_profiles to authenticated, anon;
grant insert (id, project_id, name, role, username, permissions, restrictions)
  on user_profiles to authenticated;
grant update (name, role, username, permissions, restrictions)
  on user_profiles to authenticated;
grant delete on user_profiles to authenticated;

-- future tables keep working
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public
  grant all on tables to service_role;
