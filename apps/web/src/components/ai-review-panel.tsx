"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { reviewTests } from "@/app/projects/[id]/ai-actions";
import type { ReviewResponse } from "@/lib/ai-service";
import { cn } from "@/lib/utils";

const VERDICT_STYLES: Record<string, string> = {
  pass: "bg-green-100 text-green-800",
  flagged: "bg-amber-100 text-amber-800",
  blocked: "bg-red-100 text-red-800",
};

const SEVERITY_STYLES: Record<string, string> = {
  info: "text-muted-foreground",
  warning: "text-amber-700",
  blocking: "text-red-700 font-medium",
};

/**
 * Runs AI review on the selected tests and shows verdicts + findings with the
 * AI's plain-language reasoning (spec §12). Blocking findings open
 * clarifications that must be answered before execution.
 */
export function AiReviewPanel({ projectId, selectedIds }: { projectId: string; selectedIds: string[] }) {
  const [results, setResults] = useState<{ testCaseId: string; review: ReviewResponse }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (selectedIds.length === 0 && !results) return null;

  function run() {
    startTransition(async () => {
      const res = await reviewTests(projectId, selectedIds);
      if (res.error) setError(res.error);
      else {
        setError(null);
        setResults(res.results ?? []);
      }
    });
  }

  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-3">
      <div className="flex items-center gap-3">
        <span className="text-sm font-medium">AI review (pre-execution gate)</span>
        {selectedIds.length > 0 && (
          <Button size="sm" variant="outline" disabled={pending} onClick={run}>
            {pending ? "Reviewing…" : `Review ${selectedIds.length} selected test${selectedIds.length === 1 ? "" : "s"}`}
          </Button>
        )}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {results?.map(({ testCaseId, review }) => (
        <div key={testCaseId} className="space-y-1 rounded-md border bg-background p-3 text-sm">
          <div className="flex items-center gap-2">
            <span className={cn("rounded px-2 py-0.5 text-xs", VERDICT_STYLES[review.verdict])}>
              {review.verdict}
            </span>
            <span className="text-xs text-muted-foreground">{testCaseId.slice(0, 8)}</span>
          </div>
          <p className="text-muted-foreground">{review.reasoning}</p>
          {review.findings.length > 0 && (
            <ul className="list-inside list-disc space-y-0.5">
              {review.findings.map((f, i) => (
                <li key={i} className={SEVERITY_STYLES[f.severity]}>
                  <span className="uppercase text-xs">[{f.category}]</span> {f.message}
                  {f.suggestion && <span className="italic"> {f.suggestion}</span>}
                </li>
              ))}
            </ul>
          )}
          {review.verdict === "blocked" && (
            <p className="text-xs text-red-700">
              Execution blocked — answer the clarification question(s) on the project page, then re-review.
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
