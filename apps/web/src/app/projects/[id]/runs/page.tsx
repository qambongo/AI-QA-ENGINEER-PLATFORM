import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { Project, TestRun } from "@ai-qa/shared";

const RUN_STATUS_STYLES: Record<string, string> = {
  queued: "bg-secondary text-secondary-foreground",
  running: "bg-blue-100 text-blue-800",
  completed: "bg-green-100 text-green-800",
  failed: "bg-red-100 text-red-800",
};

export default async function RunsPage({ params }: { params: { id: string } }) {
  const supabase = createClient();
  const [{ data: project }, { data: runs }] = await Promise.all([
    supabase.from("projects").select("*").eq("id", params.id).maybeSingle(),
    supabase.from("test_runs").select("*").eq("project_id", params.id).order("started_at", { ascending: false }).limit(50),
  ]);
  if (!project) notFound();

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-8">
      <div>
        <Link href={`/projects/${params.id}`} className="text-sm text-muted-foreground hover:underline">
          ← {(project as Project).name}
        </Link>
        <h1 className="mt-1 text-2xl font-bold">Test runs</h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Runs ({runs?.length ?? 0})</CardTitle>
          <CardDescription>Live status updates on refresh; evidence available per result.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {!runs?.length && (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No runs yet. Start one from the test repository.
            </p>
          )}
          {(runs as TestRun[] | null)?.map((run) => (
            <Link
              key={run.id}
              href={`/projects/${params.id}/runs/${run.id}`}
              className="flex items-center justify-between rounded-md border p-3 transition-colors hover:bg-accent"
            >
              <div>
                <p className="text-sm font-medium">Run {run.id.slice(0, 8)}</p>
                <p className="text-xs text-muted-foreground">
                  {new Date(run.started_at).toLocaleString()}
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span className="text-green-700">{run.passed} passed</span>
                <span className="text-red-700">{run.failed} failed</span>
                <span className="text-amber-700">{run.blocked} blocked</span>
                <span className={cn("rounded px-2 py-0.5", RUN_STATUS_STYLES[run.status])}>{run.status}</span>
              </div>
            </Link>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
