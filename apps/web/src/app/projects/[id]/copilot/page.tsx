import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CopilotChat } from "@/components/copilot-chat";
import type { Project } from "@ai-qa/shared";

export default async function CopilotPage({ params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: project } = await supabase.from("projects").select("*").eq("id", params.id).maybeSingle();
  if (!project) notFound();

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-8">
      <div>
        <Link href={`/projects/${params.id}`} className="text-sm text-muted-foreground hover:underline">
          ← {(project as Project).name}
        </Link>
        <h1 className="mt-1 text-2xl font-bold">Copilot</h1>
      </div>
      <CopilotChat projectId={params.id} />
    </div>
  );
}
