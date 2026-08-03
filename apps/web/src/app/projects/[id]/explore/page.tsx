import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ExplorationLauncher } from "@/components/exploration-launcher";
import { ExplorationList, type ExplorationRow } from "@/components/exploration-list";
import type { Project, TestCase, UserProfile } from "@ai-qa/shared";

export default async function ExplorePage({ params }: { params: { id: string } }) {
  const supabase = createClient();

  const [{ data: project }, { data: explorations }, { data: profiles }] = await Promise.all([
    supabase.from("projects").select("*").eq("id", params.id).maybeSingle(),
    supabase.from("explorations").select("*").eq("project_id", params.id).order("created_at", { ascending: false }).limit(20),
    supabase
      .from("user_profiles")
      .select("id, project_id, name, role, username, permissions, restrictions")
      .eq("project_id", params.id),
  ]);
  if (!project) notFound();

  // AI-generated tests for awaiting-approval explorations (identified by description prefix)
  const { data: generatedTests } = await supabase
    .from("test_cases")
    .select("*")
    .eq("project_id", params.id)
    .like("description", "[AI exploratory:%")
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-8">
      <div>
        <Link href={`/projects/${params.id}`} className="text-sm text-muted-foreground hover:underline">
          ← {(project as Project).name}
        </Link>
        <h1 className="mt-1 text-2xl font-bold">Exploratory testing</h1>
      </div>

      <ExplorationLauncher
        projectId={params.id}
        profiles={(profiles ?? []) as UserProfile[]}
        isProduction={(project as Project).environment === "Production"}
      />

      <ExplorationList
        projectId={params.id}
        explorations={(explorations ?? []) as ExplorationRow[]}
        generatedTests={(generatedTests ?? []) as TestCase[]}
        profiles={(profiles ?? []) as UserProfile[]}
      />
    </div>
  );
}
