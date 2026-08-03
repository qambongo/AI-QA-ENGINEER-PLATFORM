"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Project } from "@ai-qa/shared";

const ENVIRONMENTS = ["Development", "QA", "Staging", "Production"] as const;
const APP_TYPES = ["Web", "Mobile", "API"] as const;
const BROWSERS = ["Chrome", "Firefox", "Edge"] as const;

const AI_PROVIDERS = [
  { value: "default", label: "Platform default", modelHint: "" },
  { value: "openai", label: "OpenAI", modelHint: "gpt-4o" },
  { value: "anthropic", label: "Anthropic (Claude)", modelHint: "claude-sonnet-4-20250514" },
  { value: "deepseek", label: "DeepSeek", modelHint: "deepseek-chat" },
  { value: "groq", label: "Groq", modelHint: "llama-3.3-70b-versatile" },
  { value: "openrouter", label: "OpenRouter", modelHint: "anthropic/claude-sonnet-4" },
  { value: "ollama", label: "Ollama (local)", modelHint: "llama3.1" },
  { value: "custom", label: "Custom endpoint", modelHint: "model name required" },
] as const;

interface ProjectFormProps {
  project?: Project;
  action: (formData: FormData) => Promise<{ error?: string }>;
  submitLabel: string;
}

export function ProjectForm({ project, action, submitLabel }: ProjectFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [environment, setEnvironment] = useState(project?.environment ?? "QA");
  const [appType, setAppType] = useState(project?.app_type ?? "Web");
  const [browser, setBrowser] = useState(project?.browser ?? "Chrome");
  const [aiProvider, setAiProvider] = useState<string>(project?.ai_provider ?? "default");

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    formData.set("environment", environment);
    formData.set("app_type", appType);
    formData.set("browser", browser);
    formData.set("ai_provider", aiProvider);
    startTransition(async () => {
      const result = await action(formData);
      if (result?.error) setError(result.error);
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="name">Project name</Label>
        <Input id="name" name="name" required defaultValue={project?.name} placeholder="My Web App" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="url">Application URL</Label>
        <Input id="url" name="url" type="url" required defaultValue={project?.url} placeholder="https://app.example.com" />
      </div>
      <div className="grid grid-cols-3 gap-4">
        <div className="space-y-2">
          <Label>Environment</Label>
          <Select value={environment} onValueChange={(v) => setEnvironment(v as typeof environment)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {ENVIRONMENTS.map((e) => <SelectItem key={e} value={e}>{e}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>App type</Label>
          <Select value={appType} onValueChange={(v) => setAppType(v as typeof appType)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {APP_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Browser</Label>
          <Select value={browser} onValueChange={(v) => setBrowser(v as typeof browser)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {BROWSERS.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>AI agent (LLM)</Label>
          <Select value={aiProvider} onValueChange={setAiProvider}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {AI_PROVIDERS.map((p) => (
                <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            API keys are configured server-side, never stored with the project.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ai_model">Model (optional override)</Label>
          <Input
            id="ai_model"
            name="ai_model"
            defaultValue={project?.ai_model ?? ""}
            placeholder={AI_PROVIDERS.find((p) => p.value === aiProvider)?.modelHint || "provider default"}
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="context">Project context</Label>
        <Textarea
          id="context"
          name="context"
          rows={5}
          defaultValue={project?.context ?? ""}
          placeholder="Domain description, key business rules, anything the AI QA engineer should know about this application…"
        />
      </div>
      {environment === "Production" && (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          Production environment: every AI-initiated execution against this project will require explicit
          confirmation before it runs.
        </p>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
}
