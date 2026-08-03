"use client";

import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { uploadTestCases } from "@/app/projects/[id]/tests/actions";
import type { UploadSummary } from "@/app/projects/[id]/tests/actions";

export function TestUpload({ projectId }: { projectId: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [summary, setSummary] = useState<UploadSummary | null>(null);
  const [pending, startTransition] = useTransition();

  function onFileChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const formData = new FormData();
    formData.set("file", file);
    startTransition(async () => {
      const result = await uploadTestCases(projectId, formData);
      setSummary(result);
      if (inputRef.current) inputRef.current.value = "";
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import test cases</CardTitle>
        <CardDescription>
          Upload .xlsx, .csv, .yaml or .json. Required fields: id, module, title, description,
          preconditions, steps, expected_results, priority, role. Imports start as{" "}
          <span className="font-medium">draft</span> until AI review.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-3">
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.csv,.yaml,.yml,.json"
            onChange={onFileChosen}
            className="hidden"
            id="test-file-input"
          />
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => inputRef.current?.click()}
          >
            {pending ? "Importing…" : "Choose file"}
          </Button>
        </div>

        {summary && (
          <div className="space-y-2 text-sm">
            {summary.error && <p className="text-destructive">{summary.error}</p>}
            {!summary.error && (
              <p>
                Imported <span className="font-medium">{summary.imported}</span> test case
                {summary.imported === 1 ? "" : "s"}
                {summary.skipped.length > 0 && (
                  <>
                    , skipped <span className="font-medium text-destructive">{summary.skipped.length}</span>
                  </>
                )}
                .
              </p>
            )}
            {summary.skipped.length > 0 && (
              <div className="max-h-48 overflow-y-auto rounded-md border border-destructive/30 bg-destructive/5 p-3">
                <p className="mb-1 font-medium">Skipped rows (fix in the source file and re-upload):</p>
                <ul className="list-inside list-disc space-y-1">
                  {summary.skipped.map((s, i) => (
                    <li key={i}>
                      Row {s.row}: {s.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
