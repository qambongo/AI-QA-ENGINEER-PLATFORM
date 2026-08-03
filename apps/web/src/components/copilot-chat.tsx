"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { sendCopilotMessage } from "@/app/projects/[id]/ai-actions";
import { startTestRun } from "@/app/projects/[id]/runs/actions";
import type { CopilotResponse } from "@/lib/ai-service";

interface ChatEntry {
  role: "user" | "assistant";
  content: string;
  proposedAction?: CopilotResponse["proposedAction"];
  actionState?: "pending" | "confirmed" | "dismissed";
}

/**
 * AI QA Copilot chat. Any action the Copilot proposes (e.g. running tests)
 * renders as an explicit confirmation card — nothing executes until the
 * user clicks confirm (spec §12: no auto-approval).
 */
export function CopilotChat({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const scrollRef = useRef<HTMLDivElement>(null);

  function send() {
    const message = input.trim();
    if (!message) return;
    setInput("");
    setEntries((prev) => [...prev, { role: "user", content: message }]);
    startTransition(async () => {
      const res = await sendCopilotMessage(projectId, message);
      if (res.error) {
        setError(res.error);
        return;
      }
      setError(null);
      setEntries((prev) => [
        ...prev,
        {
          role: "assistant",
          content: res.reply!.message,
          proposedAction: res.reply!.proposedAction,
          actionState: res.reply!.proposedAction ? "pending" : undefined,
        },
      ]);
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }));
    });
  }

  function confirmAction(index: number) {
    const entry = entries[index];
    const action = entry?.proposedAction;
    if (!action) return;
    startTransition(async () => {
      if (action.type === "run_tests") {
        const ids = (action.params.testCaseIds as string[]) ?? [];
        const result = await startTestRun(projectId, {
          testCaseIds: ids,
          userProfileId: (action.params.userProfileId as string | null) ?? null,
          confirmProduction: false,
        });
        if (result.error && !result.runId) {
          setError(result.error);
          return;
        }
        setEntries((prev) => prev.map((e, i) => (i === index ? { ...e, actionState: "confirmed" } : e)));
        if (result.runId) router.push(`/projects/${projectId}/runs/${result.runId}`);
      } else {
        // review_tests / start_exploration confirmations route to their pages
        setEntries((prev) => prev.map((e, i) => (i === index ? { ...e, actionState: "confirmed" } : e)));
        if (action.type === "start_exploration") router.push(`/projects/${projectId}/explore`);
        else router.push(`/projects/${projectId}/tests`);
      }
    });
  }

  return (
    <div className="flex h-[600px] flex-col rounded-xl border bg-card shadow">
      <div className="border-b p-4">
        <p className="font-semibold">AI QA Copilot</p>
        <p className="text-xs text-muted-foreground">
          Ask about testing, failures, coverage, security. Proposed actions always require your confirmation.
        </p>
      </div>
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
        {entries.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Try: “Why did the last run fail?” · “Find missing coverage” · “Check unauthorized access for the
            Manager role”
          </p>
        )}
        {entries.map((entry, i) => (
          <div key={i} className={entry.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div
              className={
                entry.role === "user"
                  ? "max-w-[80%] rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground"
                  : "max-w-[85%] space-y-2 rounded-lg bg-muted px-3 py-2 text-sm"
              }
            >
              <p className="whitespace-pre-wrap">{entry.content}</p>
              {entry.proposedAction && (
                <div className="rounded-md border border-primary/30 bg-background p-2">
                  <p className="text-xs font-medium">Proposed action (requires your confirmation)</p>
                  <p className="text-xs text-muted-foreground">{entry.proposedAction.label}</p>
                  {entry.actionState === "pending" && (
                    <div className="mt-1.5 flex gap-2">
                      <Button size="sm" disabled={pending} onClick={() => confirmAction(i)}>
                        Confirm
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setEntries((prev) => prev.map((e, j) => (j === i ? { ...e, actionState: "dismissed" } : e)))
                        }
                      >
                        Dismiss
                      </Button>
                    </div>
                  )}
                  {entry.actionState === "confirmed" && <p className="mt-1 text-xs text-green-700">Confirmed ✓</p>}
                  {entry.actionState === "dismissed" && <p className="mt-1 text-xs text-muted-foreground">Dismissed</p>}
                </div>
              )}
            </div>
          </div>
        ))}
        {pending && <p className="text-xs text-muted-foreground">Copilot is thinking…</p>}
      </div>
      <div className="space-y-1 border-t p-3">
        {error && <p className="text-xs text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="Ask the Copilot…"
          />
          <Button disabled={pending || !input.trim()} onClick={send}>
            Send
          </Button>
        </div>
      </div>
    </div>
  );
}
