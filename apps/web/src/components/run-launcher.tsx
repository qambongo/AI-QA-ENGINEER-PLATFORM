"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { startTestRun } from "@/app/projects/[id]/runs/actions";
import type { UserProfile } from "@ai-qa/shared";

/**
 * Launch panel for selected tests. If the project targets Production, the
 * server refuses to enqueue until the user explicitly confirms here —
 * the confirmation is never pre-checked or auto-approved (spec §12).
 */
export function RunLauncher({
  projectId,
  selectedIds,
  profiles,
  isProduction,
}: {
  projectId: string;
  selectedIds: string[];
  profiles: UserProfile[];
  isProduction: boolean;
}) {
  const router = useRouter();
  const [profileId, setProfileId] = useState<string>("none");
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function launch(confirmProduction: boolean) {
    startTransition(async () => {
      const result = await startTestRun(projectId, {
        testCaseIds: selectedIds,
        userProfileId: profileId === "none" ? null : profileId,
        confirmProduction,
      });
      if (result.needsProductionConfirmation) {
        setNeedsConfirm(true);
        setError(result.error ?? null);
        return;
      }
      if (result.error) {
        setError(result.error);
        return;
      }
      router.push(`/projects/${projectId}/runs/${result.runId}`);
    });
  }

  if (selectedIds.length === 0) return null;

  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium">
          {selectedIds.length} test{selectedIds.length === 1 ? "" : "s"} selected
        </span>
        <div className="w-56">
          <Select value={profileId} onValueChange={setProfileId}>
            <SelectTrigger>
              <SelectValue placeholder="Run as…" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No persona (unauthenticated)</SelectItem>
              {profiles.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name} ({p.role})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {!needsConfirm && (
          <Button size="sm" disabled={pending} onClick={() => launch(false)}>
            {pending ? "Starting…" : "Run selected tests"}
          </Button>
        )}
      </div>

      {needsConfirm && (
        <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 p-3">
          <p className="text-sm font-medium text-destructive">
            This project targets a <strong>Production</strong> environment.
          </p>
          <p className="text-sm text-destructive/90">
            Tests will execute real actions against the live application. This cannot be undone by the
            platform. Do you want to proceed?
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="destructive" disabled={pending} onClick={() => launch(true)}>
              {pending ? "Starting…" : "Yes, run against Production"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setNeedsConfirm(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {error && !needsConfirm && <p className="text-sm text-destructive">{error}</p>}
      {isProduction && !needsConfirm && (
        <p className="text-xs text-muted-foreground">
          Production project: you will be asked to confirm before the run starts.
        </p>
      )}
    </div>
  );
}
