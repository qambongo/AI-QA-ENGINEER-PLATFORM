"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { deleteModuleContext, upsertModuleContext } from "@/app/projects/actions";
import type { ModuleContext } from "@ai-qa/shared";

export function ModuleContextManager({
  projectId,
  modules,
}: {
  projectId: string;
  modules: ModuleContext[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ModuleContext | null>(null);
  const [adding, setAdding] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await upsertModuleContext(projectId, formData);
      if (result?.error) {
        setError(result.error);
      } else {
        setError(null);
        setAdding(false);
        setEditing(null);
      }
    });
  }

  const form = (initial?: ModuleContext) => (
    <form onSubmit={submit} className="space-y-3 rounded-md border p-4">
      <div className="space-y-2">
        <Label htmlFor="module_name">Module name</Label>
        <Input
          id="module_name"
          name="module_name"
          required
          defaultValue={initial?.module_name}
          readOnly={Boolean(initial)}
          placeholder="e.g. Employee Module"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="module_context">Module context</Label>
        <Textarea
          id="module_context"
          name="context"
          rows={4}
          defaultValue={initial?.context}
          placeholder="Who can do what in this module, business rules, known constraints…"
        />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            setAdding(false);
            setEditing(null);
            setError(null);
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Module contexts</CardTitle>
        <CardDescription>
          Per-module knowledge for the AI — e.g. which roles can do what in each module.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {modules.map((m) =>
          editing?.id === m.id ? (
            <div key={m.id}>{form(m)}</div>
          ) : (
            <div key={m.id} className="flex items-start justify-between rounded-md border p-4">
              <div className="min-w-0">
                <p className="font-medium">{m.module_name}</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">
                  {m.context || <em>No context yet</em>}
                </p>
              </div>
              <div className="ml-4 flex shrink-0 gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing(m)}>
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => startTransition(() => deleteModuleContext(projectId, m.id).then(() => {}))}
                >
                  Delete
                </Button>
              </div>
            </div>
          )
        )}
        {adding ? form() : (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            Add module
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
