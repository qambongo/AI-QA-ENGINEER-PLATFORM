import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EvidenceLinks } from "@/components/evidence-links";
import { AnalyzeFailureButton } from "@/components/analyze-failure-button";
import { cn } from "@/lib/utils";
import type { TestResult, TestRun } from "@ai-qa/shared";

const RESULT_STYLES: Record<string, string> = {
  passed: "bg-green-100 text-green-800",
  failed: "bg-red-100 text-red-800",
  blocked: "bg-amber-100 text-amber-800",
};

interface ResultWithTitle extends TestResult {
  test_cases: { title: string } | null;
}

export default async function RunDetailPage({
  params,
}: {
  params: { id: string; runId: string };
}) {
  const supabase = createClient();
  const [{ data: run }, { data: results }] = await Promise.all([
    supabase.from("test_runs").select("*").eq("id", params.runId).maybeSingle(),
    supabase
      .from("test_results")
      .select("*, test_cases(title)")
      .eq("run_id", params.runId),
  ]);
  if (!run) notFound();
  const r = run as TestRun;

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-8">
      <div>
        <Link href={`/projects/${params.id}/runs`} className="text-sm text-muted-foreground hover:underline">
          ← All runs
        </Link>
        <div className="mt-1 flex items-center justify-between">
          <h1 className="text-2xl font-bold">Run {r.id.slice(0, 8)}</h1>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-green-700">{r.passed} passed</span>
            <span className="text-red-700">{r.failed} failed</span>
            <span className="text-amber-700">{r.blocked} blocked</span>
            <span className={cn("rounded px-2 py-0.5 text-xs", RESULT_STYLES[r.status] ?? "bg-secondary")}>
              {r.status}
            </span>
          </div>
        </div>
      </div>

      {(results as ResultWithTitle[] | null)?.map((result) => (
        <Card key={result.id}>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">{result.test_cases?.title ?? "Unknown test"}</CardTitle>
              <span className={cn("rounded px-2 py-0.5 text-xs", RESULT_STYLES[result.status])}>
                {result.status}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {result.expected && (
              <div>
                <p className="font-medium">Expected</p>
                <p className="whitespace-pre-wrap text-muted-foreground">{result.expected}</p>
              </div>
            )}
            {result.actual && (
              <div>
                <p className="font-medium">Actual</p>
                <p className="whitespace-pre-wrap text-muted-foreground">{result.actual}</p>
              </div>
            )}
            {result.ai_analysis && (
              <div className="rounded-md border border-blue-200 bg-blue-50 p-3">
                <p className="font-medium text-blue-900">AI analysis</p>
                <p className="whitespace-pre-wrap text-blue-800">{result.ai_analysis}</p>
              </div>
            )}
            <EvidenceLinks
              screenshot={result.screenshot_url}
              video={result.video_url}
              trace={result.trace_url}
            />
            {result.status !== "passed" && !result.ai_analysis && (
              <AnalyzeFailureButton projectId={params.id} resultId={result.id} />
            )}
          </CardContent>
        </Card>
      ))}

      {!results?.length && (
        <p className="py-8 text-center text-sm text-muted-foreground">
          No results yet — the run may still be executing. Refresh to update.
        </p>
      )}
    </div>
  );
}
