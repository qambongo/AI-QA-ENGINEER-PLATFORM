import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { TestUpload } from "@/components/test-upload";
import { TestRepository } from "@/components/test-repository";
import type { Project, TestCase, UserProfile } from "@ai-qa/shared";

export default async function TestsPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { module?: string; status?: string };
}) {
  const supabase = createClient();

  const { data: project } = await supabase.from("projects").select("*").eq("id", params.id).maybeSingle();
  if (!project) notFound();

  let query = supabase
    .from("test_cases")
    .select("*")
    .eq("project_id", params.id)
    .order("created_at", { ascending: false });
  if (searchParams.module) query = query.eq("module", searchParams.module);
  if (searchParams.status) query = query.eq("status", searchParams.status);
  const { data: testCases } = await query;

  const [{ data: allModules }, { data: profiles }] = await Promise.all([
    supabase.from("test_cases").select("module").eq("project_id", params.id),
    supabase
      .from("user_profiles")
      .select("id, project_id, name, role, username, permissions, restrictions")
      .eq("project_id", params.id)
      .order("name"),
  ]);
  const modules = Array.from(new Set((allModules ?? []).map((r) => r.module).filter(Boolean))) as string[];

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-8">
      <div>
        <Link href={`/projects/${params.id}`} className="text-sm text-muted-foreground hover:underline">
          ← {(project as Project).name}
        </Link>
        <div className="mt-1 flex items-center justify-between">
          <h1 className="text-2xl font-bold">Test repository</h1>
        </div>
      </div>

      <TestUpload projectId={params.id} />
      <TestRepository
        projectId={params.id}
        testCases={(testCases ?? []) as TestCase[]}
        modules={modules}
        activeModule={searchParams.module}
        activeStatus={searchParams.status}
        profiles={(profiles ?? []) as UserProfile[]}
        isProduction={(project as Project).environment === "Production"}
      />
    </div>
  );
}
