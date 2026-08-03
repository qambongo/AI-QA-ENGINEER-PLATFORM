-- ============================================================
-- Storage: evidence bucket (screenshots, videos, traces).
-- Objects are written by the worker (service_role). Members read
-- evidence for their projects; object path convention:
--   evidence/<project_id>/<run_id>/<file>
-- ============================================================

insert into storage.buckets (id, name, public)
values ('evidence', 'evidence', false)
on conflict (id) do nothing;

create policy "members read evidence for their projects"
  on storage.objects for select
  using (
    bucket_id = 'evidence'
    and is_project_member(((string_to_array(name, '/'))[1])::uuid)
  );

-- No insert/update/delete policies for client roles: only the
-- worker/service layer (service_role, bypasses RLS) writes evidence.
