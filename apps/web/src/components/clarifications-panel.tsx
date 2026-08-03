"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { answerClarification } from "@/app/projects/[id]/ai-actions";

export interface ClarificationRow {
  id: string;
  question: string;
  category: string;
  status: string;
  test_case_id: string | null;
  created_at: string;
}

/** Open questions from the AI; execution of affected tests stays blocked until answered. */
export function ClarificationsPanel({
  projectId,
  clarifications,
}: {
  projectId: string;
  clarifications: ClarificationRow[];
}) {
  const [answeringId, setAnsweringId] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const open = clarifications.filter((c) => c.status === "open");
  if (open.length === 0) return null;

  function submit(id: string) {
    startTransition(async () => {
      const res = await answerClarification(projectId, id, answer);
      if (res.error) setError(res.error);
      else {
        setError(null);
        setAnsweringId(null);
        setAnswer("");
      }
    });
  }

  return (
    <Card className="border-amber-300">
      <CardHeader>
        <CardTitle className="text-amber-800">AI needs clarification ({open.length})</CardTitle>
        <CardDescription>
          The AI never assumes missing requirements. Affected tests are blocked from execution until you answer.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {open.map((c) => (
          <div key={c.id} className="space-y-2 rounded-md border p-3 text-sm">
            <p>
              <span className="mr-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs uppercase text-amber-800">
                {c.category}
              </span>
              {c.question}
            </p>
            {answeringId === c.id ? (
              <div className="space-y-2">
                <Textarea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your answer…" />
                {error && <p className="text-destructive">{error}</p>}
                <div className="flex gap-2">
                  <Button size="sm" disabled={pending} onClick={() => submit(c.id)}>
                    {pending ? "Saving…" : "Submit answer"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setAnsweringId(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="outline" onClick={() => { setAnsweringId(c.id); setAnswer(""); }}>
                Answer
              </Button>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
