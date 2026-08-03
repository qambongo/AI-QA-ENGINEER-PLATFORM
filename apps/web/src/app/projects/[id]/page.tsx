import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProjectForm } from "@/components/project-form";
import { ModuleContextManager } from "@/components/module-context-manager";
import { UserProfileManager } from "@/components/user-profile-manager";
import { DeleteProjectButton } from "@/components/delete-project-button";
import { ClarificationsPanel, type ClarificationRow } from "@/components/clarifications-panel";
import { updateProject } from "../actions";
import type { ModuleContext, Project, UserProfile } from "@ai-qa/shared";

export default async function ProjectDetailPage({ params }: { params: { id: string } }) {
  const supabase = createClient();

  const [{ data: project }, { data: modules }, { data: profiles }, { data: clarifications }] = await Promise.all([
    supabase.from("projects").select("*").eq("id", params.id).maybeSingle(),
    supabase.from("module_contexts").select("*").eq("project_id", params.id).order("module_name"),
    supabase
      .from("user_profiles")
      // encrypted_password intentionally excluded — column is revoked for client roles anyway
      .select("id, project_id, name, role, username, permissions, restrictions")
      .eq("project_id", params.id)
      .order("name"),
    supabase
      .from("clarifications")
      .select("id, question, category, status, test_case_id, created_at")
      .eq("project_id", params.id)
      .eq("status", "open")
      .order("created_at"),
  ]);

  if (!project) notFound();
  const updateAction = updateProject.bind(null, params.id);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-8">
      <div className="flex items-center justify-between">
        <div>
          <Link href="/projects" className="text-sm text-muted-foreground hover:underline">
            ← Back to projects
          </Link>
          <h1 className="mt-1 text-2xl font-bold">{(project as Project).name}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href={`/projects/${params.id}/tests`}
            className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow hover:bg-primary/90"
          >
            Test repository
          </Link>
          <Link
            href={`/projects/${params.id}/runs`}
            className="inline-flex h-9 items-center rounded-md border border-input bg-background px-4 text-sm font-medium shadow-sm hover:bg-accent"
          >
            Runs
          </Link>
          <Link
            href={`/projects/${params.id}/explore`}
            className="inline-flex h-9 items-center rounded-md border border-input bg-background px-4 text-sm font-medium shadow-sm hover:bg-accent"
          >
            Explore
          </Link>
          <Link
            href={`/projects/${params.id}/copilot`}
            className="inline-flex h-9 items-center rounded-md border border-input bg-background px-4 text-sm font-medium shadow-sm hover:bg-accent"
          >
            Copilot
          </Link>
          <DeleteProjectButton projectId={params.id} />
        </div>
      </div>

      <ClarificationsPanel
        projectId={params.id}
        clarifications={(clarifications ?? []) as ClarificationRow[]}
      />

      <Card>
        <CardHeader>
          <CardTitle>Project settings & context</CardTitle>
          <CardDescription>
            Project-level context is given to the AI QA engineer on every task for this project.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProjectForm project={project as Project} action={updateAction} submitLabel="Save changes" />
        </CardContent>
      </Card>

      <ModuleContextManager projectId={params.id} modules={(modules ?? []) as ModuleContext[]} />

      <UserProfileManager projectId={params.id} profiles={(profiles ?? []) as UserProfile[]} />
    </div>
  );
}
