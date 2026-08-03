"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { enqueueTestExecution } from "@/lib/queue";

/**
 * Run-trigger action. Guardrails (spec §12):
 * - Runs against a Production project require confirmProduction=true from an
 *   explicit UI confirmation step; the server re-checks it — never auto-approved.
 */

const startRunSchema = z.object({
  testCaseIds: z.array(z.string().uuid()).min(1),
  userProfileId: z.string().uuid().nullable(),
  confirmProduction: z.boolean().default(false),
});

export interface StartRunResult {
  runId?: string;
  needsProductionConfirmation?: boolean;
  error?: string;
}

export async function startTestRun(
  projectId: string,
  input: z.infer<typeof startRunSchema>
): Promise<StartRunResult> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const parsed = startRunSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors.map((e) => e.message).join("; ") };
  }

  const { data: project } = await supabase
    .from("projects")
    .select("id, url, environment, browser")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) return { error: "Project not found or you are not a member" };

  // Server-side re-check of the Production guardrail
  if (project.environment === "Production" && !parsed.data.confirmProduction) {
    return {
      needsProductionConfirmation: true,
      error:
        "This project targets a Production environment. Explicit confirmation is required before any tests run.",
    };
  }

  // Only reviewed/approved tests are executable; drafts and flagged tests are not.
  const { data: runnable } = await supabase
    .from("test_cases")
    .select("id, status")
    .eq("project_id", projectId)
    .in("id", parsed.data.testCaseIds);

  const runnableIds = (runnable ?? []).filter((t) => t.status === "approved" || t.status === "reviewed").map((t) => t.id);
  const excluded = (runnable ?? []).length - runnableIds.length;
  if (runnableIds.length === 0) {
    return {
      error:
        "None of the selected tests are executable. Tests must be 'reviewed' or 'approved' (AI review) before running — drafts and flagged tests are blocked.",
    };
  }

  const { data: run, error: runError } = await supabase
    .from("test_runs")
    .insert({ project_id: projectId, status: "queued" })
    .select("id")
    .single();
  if (runError) return { error: runError.message };

  try {
    await enqueueTestExecution({
      runId: run.id,
      projectId,
      testCaseIds: runnableIds,
      userProfileId: parsed.data.userProfileId,
      browser: (project.browser ?? "Chrome") as "Chrome" | "Firefox" | "Edge",
      baseUrl: project.url,
    });
  } catch (e) {
    await supabase.from("test_runs").update({ status: "failed", completed_at: new Date().toISOString() }).eq("id", run.id);
    return { error: `Could not enqueue the run (is Redis running?): ${(e as Error).message}` };
  }

  await supabase.from("audit_logs").insert({
    project_id: projectId,
    actor_user_id: user.id,
    actor_type: "user",
    action: "test_run.started",
    detail: {
      run_id: run.id,
      test_count: runnableIds.length,
      excluded_not_reviewed: excluded,
      production_confirmed: project.environment === "Production" ? true : undefined,
    },
  });

  revalidatePath(`/projects/${projectId}/runs`);
  return { runId: run.id };
}

/** Signed, short-lived URL for evidence stored in the private bucket. */
export async function getEvidenceUrl(path: string): Promise<{ url?: string; error?: string }> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // RLS on storage.objects verifies project membership via the path prefix,
  // but createSignedUrl needs the authenticated client anyway.
  const { data, error } = await supabase.storage.from("evidence").createSignedUrl(path, 60 * 10);
  if (error) return { error: error.message };
  return { url: data.signedUrl };
}
