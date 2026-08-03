"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { analyzeResult } from "@/app/projects/[id]/ai-actions";

export function AnalyzeFailureButton({ projectId, resultId }: { projectId: string; resultId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-1">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await analyzeResult(projectId, resultId);
            if (res.error) setError(res.error);
          })
        }
      >
        {pending ? "Analyzing…" : "AI: analyze failure"}
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
