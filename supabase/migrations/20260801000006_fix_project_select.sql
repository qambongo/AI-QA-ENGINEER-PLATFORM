-- INSERT ... RETURNING evaluates the SELECT policy before the AFTER-trigger
-- has added the creator to project_members. Allow creators to read their own
-- projects directly so project creation can return the new row.
drop policy "members can read projects" on projects;
create policy "members and creator can read projects"
  on projects for select
  using (is_project_member(id) or created_by = auth.uid());
