"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  requestCopilot,
  requestExplorationRun,
  requestFailureAnalysis,
  requestReview,
  type CopilotResponse,
  type ReviewResponse,
} from "@/lib/ai-service";
import { enqueueCrawl } from "@/lib/exploration-queue";

/** Server actions bridging the UI to the AI service (Sprint 4/5). */

async function requireMember(projectId: string) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: member } = await supabase
    .from("project_members")
    .select("project_id")
    .eq("project_id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!member) throw new Error("Not a member of this project");
  return { supabase, user };
}

export async function reviewTests(
  projectId: string,
  testCaseIds: string[]
): Promise<{ results?: { testCaseId: string; review: ReviewResponse }[]; error?: string }> {
  await requireMember(projectId);
  if (!testCaseIds.length) return { error: "No tests selected" };
  try {
    const results = [];
    for (const id of testCaseIds.slice(0, 25)) {
      results.push({ testCaseId: id, review: await requestReview(id) });
    }
    revalidatePath(`/projects/${projectId}/tests`);
    return { results };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function analyzeResult(projectId: string, resultId: string): Promise<{ analysis?: string; error?: string }> {
  await requireMember(projectId);
  try {
    const { analysis } = await requestFailureAnalysis(resultId);
    revalidatePath(`/projects/${projectId}/runs`);
    return { analysis };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function sendCopilotMessage(
  projectId: string,
  message: string
): Promise<{ reply?: CopilotResponse; error?: string }> {
  const { user } = await requireMember(projectId);
  const trimmed = message.trim();
  if (!trimmed || trimmed.length > 4000) return { error: "Message must be 1–4000 characters" };
  try {
    const reply = await requestCopilot(projectId, user.id, trimmed);
    return { reply };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function answerClarification(
  projectId: string,
  clarificationId: string,
  answer: string
): Promise<{ error?: string }> {
  const { supabase, user } = await requireMember(projectId);
  const trimmed = answer.trim();
  if (!trimmed) return { error: "Answer cannot be empty" };
  const { error } = await supabase
    .from("clarifications")
    .update({ status: "answered", answer: trimmed, answered_by: user.id, answered_at: new Date().toISOString() })
    .eq("id", clarificationId)
    .eq("project_id", projectId);
  if (error) return { error: error.message };
  await supabase.from("audit_logs").insert({
    project_id: projectId,
    actor_user_id: user.id,
    actor_type: "user",
    action: "clarification.answered",
    detail: { clarification_id: clarificationId },
  });
  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/projects/${projectId}/tests`);
  return {};
}

const startExplorationSchema = z.object({
  goal: z.string().min(10).max(2000),
  userProfileId: z.string().uuid().nullable(),
  maxPages: z.number().int().min(1).max(50).default(15),
  confirmProduction: z.boolean().default(false),
  aiProvider: z
    .enum(["default", "openai", "anthropic", "deepseek", "groq", "openrouter", "ollama", "custom"])
    .default("default"),
  aiModel: z.string().max(200).optional().nullable(),
});

export async function startExploration(
  projectId: string,
  input: z.infer<typeof startExplorationSchema>
): Promise<{ explorationId?: string; needsProductionConfirmation?: boolean; error?: string }> {
  const { supabase, user } = await requireMember(projectId);
  const parsed = startExplorationSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors.map((e) => e.message).join("; ") };

  const { data: project } = await supabase
    .from("projects")
    .select("url, environment, browser")
    .eq("id", projectId)
    .single();
  if (!project) return { error: "Project not found" };

  if (project.environment === "Production" && !parsed.data.confirmProduction) {
    return {
      needsProductionConfirmation: true,
      error: "Exploration will interact with a Production application. Explicit confirmation required.",
    };
  }

  const { data: exploration, error } = await supabase
    .from("explorations")
    .insert({
      project_id: projectId,
      goal: parsed.data.goal,
      created_by: user.id,
      ai_provider: parsed.data.aiProvider,
      ai_model: parsed.data.aiModel ?? null,
    })
    .select("id")
    .single();
  if (error) return { error: error.message };

  try {
    await enqueueCrawl({
      explorationId: exploration.id,
      projectId,
      baseUrl: project.url,
      browser: (project.browser ?? "Chrome") as "Chrome" | "Firefox" | "Edge",
      userProfileId: parsed.data.userProfileId,
      maxPages: parsed.data.maxPages,
    });
  } catch (e) {
    await supabase.from("explorations").update({ status: "failed" }).eq("id", exploration.id);
    return { error: `Could not enqueue crawl (is Redis running?): ${(e as Error).message}` };
  }

  await supabase.from("audit_logs").insert({
    project_id: projectId,
    actor_user_id: user.id,
    actor_type: "user",
    action: "exploration.started",
    detail: { exploration_id: exploration.id, goal: parsed.data.goal.slice(0, 200) },
  });

  revalidatePath(`/projects/${projectId}/explore`);
  return { explorationId: exploration.id };
}

/** Explicit user approval of AI-generated exploration tests → execute. */
export async function approveExplorationRun(
  projectId: string,
  explorationId: string,
  testCaseIds: string[],
  userProfileId: string | null
): Promise<{ runId?: string; error?: string }> {
  const { supabase, user } = await requireMember(projectId);
  if (!testCaseIds.length) return { error: "Select at least one generated test to execute" };
  try {
    const { runId } = await requestExplorationRun(explorationId, testCaseIds, userProfileId);
    await supabase.from("audit_logs").insert({
      project_id: projectId,
      actor_user_id: user.id,
      actor_type: "user",
      action: "exploration.run_approved",
      detail: { exploration_id: explorationId, run_id: runId, test_count: testCaseIds.length },
    });
    revalidatePath(`/projects/${projectId}/explore`);
    return { runId };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
