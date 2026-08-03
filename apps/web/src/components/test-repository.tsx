"use client";

import { useState, useTransition } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TestCaseForm } from "@/components/test-case-form";
import { RunLauncher } from "@/components/run-launcher";
import { AiReviewPanel } from "@/components/ai-review-panel";
import { approveTestCase, deleteTestCase } from "@/app/projects/[id]/tests/actions";
import { cn } from "@/lib/utils";
import type { TestCase, UserProfile } from "@ai-qa/shared";

const STATUS_STYLES: Record<string, string> = {
  draft: "bg-secondary text-secondary-foreground",
  reviewed: "bg-blue-100 text-blue-800",
  approved: "bg-green-100 text-green-800",
  flagged: "bg-red-100 text-red-800",
};

const PRIORITY_STYLES: Record<string, string> = {
  Low: "bg-secondary text-secondary-foreground",
  Medium: "bg-blue-100 text-blue-800",
  High: "bg-amber-100 text-amber-800",
  Critical: "bg-red-100 text-red-800",
};

export function TestRepository({
  projectId,
  testCases,
  modules,
  activeModule,
  activeStatus,
  profiles,
  isProduction,
}: {
  projectId: string;
  testCases: TestCase[];
  modules: string[];
  activeModule?: string;
  activeStatus?: string;
  profiles: UserProfile[];
  isProduction: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function setFilter(key: "module" | "status", value?: string) {
    const params = new URLSearchParams();
    if (key === "module" ? value : activeModule) params.set("module", key === "module" ? value! : activeModule!);
    if (key === "status" ? value : activeStatus) params.set("status", key === "status" ? value! : activeStatus!);
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Test cases ({testCases.length})</CardTitle>
            <CardDescription>Draft tests must pass AI review before execution.</CardDescription>
          </div>
          {!adding && (
            <Button size="sm" onClick={() => setAdding(true)}>
              New test case
            </Button>
          )}
        </div>
        {(modules.length > 0 || activeStatus) && (
          <div className="flex flex-wrap gap-1 pt-2">
            <FilterChip label="All modules" active={!activeModule} onClick={() => setFilter("module", undefined)} />
            {modules.map((m) => (
              <FilterChip key={m} label={m} active={activeModule === m} onClick={() => setFilter("module", m)} />
            ))}
            <span className="mx-2 border-l" />
            <FilterChip label="All statuses" active={!activeStatus} onClick={() => setFilter("status", undefined)} />
            {["draft", "reviewed", "approved", "flagged"].map((s) => (
              <FilterChip key={s} label={s} active={activeStatus === s} onClick={() => setFilter("status", s)} />
            ))}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <AiReviewPanel projectId={projectId} selectedIds={Array.from(selected)} />
        <RunLauncher
          projectId={projectId}
          selectedIds={Array.from(selected)}
          profiles={profiles}
          isProduction={isProduction}
        />

        {adding && <TestCaseForm projectId={projectId} onDone={() => setAdding(false)} />}

        {testCases.length === 0 && !adding && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No test cases yet. Import a file above or create one manually.
          </p>
        )}

        {testCases.map((tc) =>
          editingId === tc.id ? (
            <TestCaseForm key={tc.id} projectId={projectId} testCase={tc} onDone={() => setEditingId(null)} />
          ) : (
            <div key={tc.id} className="rounded-md border">
              <div className="flex items-center gap-2 pl-3">
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0 accent-primary"
                  checked={selected.has(tc.id)}
                  onChange={() => toggleSelected(tc.id)}
                  aria-label={`Select ${tc.title}`}
                />
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 p-3 text-left"
                onClick={() => setExpandedId(expandedId === tc.id ? null : tc.id)}
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{tc.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {tc.module} · {tc.role}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 text-xs">
                  {tc.priority && (
                    <span className={cn("rounded px-2 py-0.5", PRIORITY_STYLES[tc.priority])}>{tc.priority}</span>
                  )}
                  <span className={cn("rounded px-2 py-0.5", STATUS_STYLES[tc.status])}>{tc.status}</span>
                </div>
              </button>
              </div>

              {expandedId === tc.id && (
                <div className="space-y-3 border-t p-3 text-sm">
                  {tc.description && <p className="text-muted-foreground">{tc.description}</p>}
                  {tc.preconditions && (
                    <div>
                      <p className="font-medium">Preconditions</p>
                      <p className="text-muted-foreground">{tc.preconditions}</p>
                    </div>
                  )}
                  <div>
                    <p className="font-medium">Steps</p>
                    <ol className="list-inside list-decimal text-muted-foreground">
                      {tc.steps.map((s) => (
                        <li key={s.order}>
                          {s.action}
                          {s.data && <span className="text-xs"> — {s.data}</span>}
                        </li>
                      ))}
                    </ol>
                  </div>
                  {tc.expected_results && (
                    <div>
                      <p className="font-medium">Expected results</p>
                      <p className="text-muted-foreground">{tc.expected_results}</p>
                    </div>
                  )}
                  <div className="flex gap-2 pt-1">
                    {tc.status !== "approved" && (
                      <Button
                        size="sm"
                        disabled={pending}
                        onClick={() =>
                          startTransition(async () => {
                            await approveTestCase(projectId, tc.id);
                          })
                        }
                      >
                        Approve for execution
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => setEditingId(tc.id)}>
                      Edit
                    </Button>
                    {deletingId === tc.id ? (
                      <>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={pending}
                          onClick={() =>
                            startTransition(async () => {
                              await deleteTestCase(projectId, tc.id);
                              setDeletingId(null);
                            })
                          }
                        >
                          {pending ? "Deleting…" : "Confirm delete"}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeletingId(null)}>
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setDeletingId(tc.id)}>
                        Delete
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        )}
      </CardContent>
    </Card>
  );
}

function FilterChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent"
      )}
    >
      {label}
    </button>
  );
}
