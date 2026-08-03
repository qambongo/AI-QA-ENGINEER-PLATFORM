"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { startExploration } from "@/app/projects/[id]/ai-actions";
import type { UserProfile } from "@ai-qa/shared";

const AI_PROVIDERS = [
  { value: "default", label: "Project default" },
  { value: "openai", label: "OpenAI" },
  { value: "anthropic", label: "Anthropic (Claude)" },
  { value: "deepseek", label: "DeepSeek" },
  { value: "groq", label: "Groq" },
  { value: "openrouter", label: "OpenRouter" },
  { value: "ollama", label: "Ollama (local)" },
  { value: "custom", label: "Custom endpoint" },
] as const;

export function ExplorationLauncher({
  projectId,
  profiles,
  isProduction,
}: {
  projectId: string;
  profiles: UserProfile[];
  isProduction: boolean;
}) {
  const [goal, setGoal] = useState("");
  const [profileId, setProfileId] = useState("none");
  const [aiProvider, setAiProvider] = useState("default");
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function launch(confirmProduction: boolean) {
    startTransition(async () => {
      const res = await startExploration(projectId, {
        goal,
        userProfileId: profileId === "none" ? null : profileId,
        maxPages: 15,
        confirmProduction,
        aiProvider: aiProvider as Parameters<typeof startExploration>[1]["aiProvider"],
        aiModel: null,
      });
      if (res.needsProductionConfirmation) {
        setNeedsConfirm(true);
        setError(res.error ?? null);
        return;
      }
      if (res.error) setError(res.error);
      else {
        setError(null);
        setNeedsConfirm(false);
        setGoal("");
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Start an exploration</CardTitle>
        <CardDescription>
          Works with zero test cases: the agent crawls the app, generates tests for what it finds, and waits
          for your approval before executing anything.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Textarea
          rows={3}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder='e.g. "Explore the Employee Module. Find functional issues, permission issues, and validation problems."'
        />
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-56">
            <Select value={profileId} onValueChange={setProfileId}>
              <SelectTrigger>
                <SelectValue placeholder="Crawl as…" />
              </SelectTrigger>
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
          <div className="w-56">
            <Select value={aiProvider} onValueChange={setAiProvider}>
              <SelectTrigger>
                <SelectValue placeholder="AI agent…" />
              </SelectTrigger>
              <SelectContent>
                {AI_PROVIDERS.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!needsConfirm && (
            <Button disabled={pending || goal.trim().length < 10} onClick={() => launch(false)}>
              {pending ? "Starting…" : "Start exploration"}
            </Button>
          )}
        </div>
        {needsConfirm && (
          <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 p-3">
            <p className="text-sm font-medium text-destructive">
              This will crawl and interact with a Production application.
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="destructive" disabled={pending} onClick={() => launch(true)}>
                Yes, explore Production
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setNeedsConfirm(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {error && !needsConfirm && <p className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
