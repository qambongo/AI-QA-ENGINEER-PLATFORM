"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { detectFormat, parseTestCaseFile, type RowError } from "@ai-qa/shared/parser";
import { prioritySchema, testStepSchema } from "@ai-qa/shared";
import { z } from "zod";

/** Test-case upload + CRUD server actions (Sprint 2). RLS enforces membership. */

const ALLOWED_MIME = new Set([
  "text/csv",
  "application/json",
  "application/x-yaml",
  "text/yaml",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream", // browsers are inconsistent for yaml/csv
  "text/plain",
]);

export interface UploadSummary {
  imported: number;
  skipped: RowError[];
  error?: string;
}

async function requireUser() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

export async function uploadTestCases(projectId: string, formData: FormData): Promise<UploadSummary> {
  const { supabase, user } = await requireUser();

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { imported: 0, skipped: [], error: "No file provided" };
  }
  const format = detectFormat(file.name);
  if (!format) {
    return { imported: 0, skipped: [], error: "Unsupported file type. Use .xlsx, .csv, .yaml or .json" };
  }
  if (file.type && !ALLOWED_MIME.has(file.type)) {
    return { imported: 0, skipped: [], error: `Unexpected content type "${file.type}"` };
  }

  let parsed;
  try {
    parsed = await parseTestCaseFile(Buffer.from(await file.arrayBuffer()), format);
  } catch (e) {
    return { imported: 0, skipped: [], error: `File could not be parsed: ${(e as Error).message}` };
  }

  if (parsed.ok.length > 0) {
    const rows = parsed.ok.map((tc) => ({
      project_id: projectId,
      module: tc.module,
      title: tc.title,
      description: tc.description || null,
      preconditions: tc.preconditions || null,
      steps: tc.steps,
      expected_results: tc.expected_results,
      priority: tc.priority,
      role: tc.role,
      status: "draft", // all imports start as draft until AI review (Sprint 4)
    }));
    const { error } = await supabase.from("test_cases").insert(rows);
    if (error) {
      return { imported: 0, skipped: parsed.errors, error: error.message };
    }
    await supabase.from("audit_logs").insert({
      project_id: projectId,
      actor_user_id: user.id,
      actor_type: "user",
      action: "test_cases.imported",
      detail: { file: file.name, imported: rows.length, skipped: parsed.errors.length },
    });
  }

  revalidatePath(`/projects/${projectId}/tests`);
  return { imported: parsed.ok.length, skipped: parsed.errors };
}

const testCaseFormSchema = z.object({
  module: z.string().min(1).max(200),
  title: z.string().min(1).max(500),
  description: z.string().max(10_000).optional().nullable(),
  preconditions: z.string().max(10_000).optional().nullable(),
  steps: z.array(testStepSchema).min(1),
  expected_results: z.string().min(1).max(10_000),
  priority: prioritySchema,
  role: z.string().min(1).max(200),
});

function parseTestCaseForm(formData: FormData) {
  const stepsRaw = String(formData.get("steps") ?? "");
  const steps = stepsRaw
    .split(/\r?\n/)
    .map((s) => s.replace(/^\s*\d+[.)]\s*/, "").trim())
    .filter(Boolean)
    .map((action, i) => ({ order: i + 1, action }));

  return testCaseFormSchema.safeParse({
    module: formData.get("module"),
    title: formData.get("title"),
    description: (formData.get("description") as string) || null,
    preconditions: (formData.get("preconditions") as string) || null,
    steps,
    expected_results: formData.get("expected_results"),
    priority: formData.get("priority"),
    role: formData.get("role"),
  });
}

export async function createTestCase(projectId: string, formData: FormData): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();
  const parsed = parseTestCaseForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ") };
  }
  const { error } = await supabase
    .from("test_cases")
    .insert({ project_id: projectId, ...parsed.data, status: "draft" });
  if (error) return { error: error.message };
  await supabase.from("audit_logs").insert({
    project_id: projectId,
    actor_user_id: user.id,
    actor_type: "user",
    action: "test_case.created",
    detail: { title: parsed.data.title },
  });
  revalidatePath(`/projects/${projectId}/tests`);
  return {};
}

export async function updateTestCase(
  projectId: string,
  testCaseId: string,
  formData: FormData
): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();
  const parsed = parseTestCaseForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ") };
  }
  // Manual edits reset review state: intent may have changed, so AI review must re-run.
  const { error } = await supabase
    .from("test_cases")
    .update({ ...parsed.data, status: "draft" })
    .eq("id", testCaseId)
    .eq("project_id", projectId);
  if (error) return { error: error.message };
  await supabase.from("audit_logs").insert({
    project_id: projectId,
    actor_user_id: user.id,
    actor_type: "user",
    action: "test_case.updated",
    detail: { test_case_id: testCaseId },
  });
  revalidatePath(`/projects/${projectId}/tests`);
  return {};
}

/**
 * Manual approval by a human (interim gate until AI review ships in Sprint 4;
 * afterwards it remains the explicit user-approval step following AI review).
 */
export async function approveTestCase(projectId: string, testCaseId: string): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("test_cases")
    .update({ status: "approved" })
    .eq("id", testCaseId)
    .eq("project_id", projectId);
  if (error) return { error: error.message };
  await supabase.from("audit_logs").insert({
    project_id: projectId,
    actor_user_id: user.id,
    actor_type: "user",
    action: "test_case.approved",
    detail: { test_case_id: testCaseId, approved_by: "human" },
  });
  revalidatePath(`/projects/${projectId}/tests`);
  return {};
}

export async function deleteTestCase(projectId: string, testCaseId: string): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("test_cases")
    .delete()
    .eq("id", testCaseId)
    .eq("project_id", projectId);
  if (error) return { error: error.message };
  await supabase.from("audit_logs").insert({
    project_id: projectId,
    actor_user_id: user.id,
    actor_type: "user",
    action: "test_case.deleted",
    detail: { test_case_id: testCaseId },
  });
  revalidatePath(`/projects/${projectId}/tests`);
  return {};
}
