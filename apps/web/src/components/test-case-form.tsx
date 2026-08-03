"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createTestCase, updateTestCase } from "@/app/projects/[id]/tests/actions";
import type { TestCase } from "@ai-qa/shared";

const PRIORITIES = ["Low", "Medium", "High", "Critical"] as const;

export function TestCaseForm({
  projectId,
  testCase,
  onDone,
}: {
  projectId: string;
  testCase?: TestCase;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [priority, setPriority] = useState<string>(testCase?.priority ?? "Medium");
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    formData.set("priority", priority);
    startTransition(async () => {
      const result = testCase
        ? await updateTestCase(projectId, testCase.id, formData)
        : await createTestCase(projectId, formData);
      if (result?.error) setError(result.error);
      else onDone();
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-md border p-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="tc-module">Module</Label>
          <Input id="tc-module" name="module" required defaultValue={testCase?.module ?? ""} placeholder="Employee" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="tc-role">Role</Label>
          <Input id="tc-role" name="role" required defaultValue={testCase?.role ?? ""} placeholder="Manager" />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="tc-title">Title</Label>
        <Input id="tc-title" name="title" required defaultValue={testCase?.title} placeholder="Create employee as Manager" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="tc-description">Description</Label>
        <Textarea id="tc-description" name="description" rows={2} defaultValue={testCase?.description ?? ""} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="tc-preconditions">Preconditions</Label>
        <Textarea id="tc-preconditions" name="preconditions" rows={2} defaultValue={testCase?.preconditions ?? ""} placeholder="e.g. An existing customer and product" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="tc-steps">Steps (one per line)</Label>
        <Textarea
          id="tc-steps"
          name="steps"
          rows={5}
          required
          defaultValue={testCase?.steps.map((s) => s.action).join("\n") ?? ""}
          placeholder={"Open Employee module\nClick Create Employee\nFill the form\nClick Save"}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="tc-expected">Expected results</Label>
          <Textarea id="tc-expected" name="expected_results" rows={2} required defaultValue={testCase?.expected_results ?? ""} />
        </div>
        <div className="space-y-2">
          <Label>Priority</Label>
          <Select value={priority} onValueChange={setPriority}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {PRIORITIES.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      {testCase && (
        <p className="text-xs text-muted-foreground">
          Editing resets this test to <span className="font-medium">draft</span> — AI review must run again
          because the test's intent may have changed.
        </p>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save test case"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
