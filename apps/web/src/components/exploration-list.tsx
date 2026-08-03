"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { approveExplorationRun } from "@/app/projects/[id]/ai-actions";
import { cn } from "@/lib/utils";
import type { TestCase, UserProfile } from "@ai-qa/shared";

export interface ExplorationRow {
  id: string;
  goal: string;
  status: string;
  report: string | null;
  run_id: string | null;
  created_at: string;
}

const STATUS_STYLES: Record<string, string> = {
  queued: "bg-secondary",
  crawling: "bg-blue-100 text-blue-800",
  generating: "bg-blue-100 text-blue-800",
  awaiting_approval: "bg-amber-100 text-amber-800",
  executing: "bg-blue-100 text-blue-800",
  completed: "bg-green-100 text-green-800",
  failed: "bg-red-100 text-red-800",
};

export function ExplorationList({
  projectId,
  explorations,
  generatedTests,
  profiles,
}: {
  projectId: string;
  explorations: ExplorationRow[];
  generatedTests: TestCase[];
  profiles: UserProfile[];
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [profileId, setProfileId] = useState("none");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function approve(explorationId: string) {
    startTransition(async () => {
      const res = await approveExplorationRun(
        projectId,
        explorationId,
        Array.from(selected),
        profileId === "none" ? null : profileId
      );
      if (res.error) setError(res.error);
      else setError(null);
    });
  }

  // executable = reviewed/approved (blocked/flagged tests need clarification first)
  const executable = generatedTests.filter((t) => t.status === "reviewed" || t.status === "approved");

  return (
    <Card>
      <CardHeader>
        <CardTitle>Explorations ({explorations.length})</CardTitle>
        <CardDescription>Refresh the page to see status progress (crawl → generate → approve → execute → report).</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {explorations.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">No explorations yet.</p>
        )}
        {explorations.map((ex) => (
          <div key={ex.id} className="rounded-md border">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 p-3 text-left"
              onClick={() => setExpandedId(expandedId === ex.id ? null : ex.id)}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{ex.goal}</p>
                <p className="text-xs text-muted-foreground">{new Date(ex.created_at).toLocaleString()}</p>
              </div>
              <span className={cn("shrink-0 rounded px-2 py-0.5 text-xs", STATUS_STYLES[ex.status])}>
                {ex.status.replace("_", " ")}
              </span>
            </button>

            {expandedId === ex.id && (
              <div className="space-y-3 border-t p-3 text-sm">
                {ex.status === "awaiting_approval" && (
                  <div className="space-y-2">
                    <p className="font-medium">
                      AI generated {generatedTests.length} test case(s); {executable.length} passed review and can
                      run. Select which to execute:
                    </p>
                    <div className="max-h-64 space-y-1 overflow-y-auto">
                      {executable.map((t) => (
                        <label key={t.id} className="flex items-center gap-2 rounded border p-2">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-primary"
                            checked={selected.has(t.id)}
                            onChange={() => toggle(t.id)}
                          />
                          <span className="min-w-0 truncate">
                            {t.title} <span className="text-xs text-muted-foreground">({t.module} · {t.role})</span>
                          </span>
                        </label>
                      ))}
                      {executable.length === 0 && (
                        <p className="text-muted-foreground">
                          No generated tests passed review yet — check the clarifications panel on the project
                          page.
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-56">
                        <Select value={profileId} onValueChange={setProfileId}>
                          <SelectTrigger><SelectValue placeholder="Run as…" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">Unauthenticated</SelectItem>
                            {profiles.map((p) => (
                              <SelectItem key={p.id} value={p.id}>
                                {p.name} ({p.role})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <Button size="sm" disabled={pending || selected.size === 0} onClick={() => approve(ex.id)}>
                        {pending ? "Starting…" : `Approve & execute ${selected.size} test(s)`}
                      </Button>
                    </div>
                    {error && <p className="text-destructive">{error}</p>}
                  </div>
                )}

                {ex.run_id && (
                  <Link href={`/projects/${projectId}/runs/${ex.run_id}`} className="text-primary underline-offset-4 hover:underline">
                    View run results →
                  </Link>
                )}

                {ex.report && (
                  <div className="rounded-md border bg-muted/30 p-3">
                    <p className="mb-1 font-medium">Findings report</p>
                    <pre className="whitespace-pre-wrap font-sans text-sm text-muted-foreground">{ex.report}</pre>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
