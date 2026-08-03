"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  projectCreateSchema,
  projectUpdateSchema,
  moduleContextUpsertSchema,
} from "@ai-qa/shared";

/** Server actions for Project CRUD + context management. RLS enforces membership. */

async function requireUser() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

async function auditLog(
  supabase: ReturnType<typeof createClient>,
  projectId: string,
  userId: string,
  action: string,
  detail: Record<string, unknown> = {}
) {
  await supabase.from("audit_logs").insert({
    project_id: projectId,
    actor_user_id: userId,
    actor_type: "user",
    action,
    detail,
  });
}

export async function createProject(formData: FormData): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();

  const parsed = projectCreateSchema.safeParse({
    name: formData.get("name"),
    url: formData.get("url"),
    environment: formData.get("environment"),
    app_type: formData.get("app_type"),
    browser: formData.get("browser") ?? "Chrome",
    context: formData.get("context") || null,
    ai_provider: formData.get("ai_provider") ?? "default",
    ai_model: (formData.get("ai_model") as string) || null,
  });
  if (!parsed.success) {
    return { error: parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ") };
  }

  const { data, error } = await supabase
    .from("projects")
    .insert({ ...parsed.data, created_by: user.id })
    .select("id")
    .single();
  if (error) return { error: error.message };

  await auditLog(supabase, data.id, user.id, "project.created", { name: parsed.data.name });
  revalidatePath("/projects");
  redirect(`/projects/${data.id}`);
}

export async function updateProject(projectId: string, formData: FormData): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();

  const parsed = projectUpdateSchema.safeParse({
    name: formData.get("name") ?? undefined,
    url: formData.get("url") ?? undefined,
    environment: formData.get("environment") ?? undefined,
    app_type: formData.get("app_type") ?? undefined,
    browser: formData.get("browser") ?? undefined,
    context: formData.has("context") ? (formData.get("context") as string) : undefined,
    ai_provider: formData.get("ai_provider") ?? undefined,
    ai_model: formData.has("ai_model") ? ((formData.get("ai_model") as string) || null) : undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ") };
  }

  const { error } = await supabase.from("projects").update(parsed.data).eq("id", projectId);
  if (error) return { error: error.message };

  await auditLog(supabase, projectId, user.id, "project.updated", { fields: Object.keys(parsed.data) });
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/projects");
  return {};
}

export async function deleteProject(projectId: string): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();
  // Audit before delete (cascade removes logs with the project; capture intent first)
  await auditLog(supabase, projectId, user.id, "project.delete_requested", {});
  const { error } = await supabase.from("projects").delete().eq("id", projectId);
  if (error) return { error: error.message };
  revalidatePath("/projects");
  redirect("/projects");
}

export async function upsertModuleContext(projectId: string, formData: FormData): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();

  const parsed = moduleContextUpsertSchema.safeParse({
    module_name: formData.get("module_name"),
    context: formData.get("context") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.errors.map((e) => e.message).join("; ") };
  }

  const { error } = await supabase
    .from("module_contexts")
    .upsert(
      { project_id: projectId, ...parsed.data },
      { onConflict: "project_id,module_name" }
    );
  if (error) return { error: error.message };

  await auditLog(supabase, projectId, user.id, "module_context.upserted", { module: parsed.data.module_name });
  revalidatePath(`/projects/${projectId}`);
  return {};
}

export async function deleteModuleContext(projectId: string, moduleContextId: string): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("module_contexts")
    .delete()
    .eq("id", moduleContextId)
    .eq("project_id", projectId);
  if (error) return { error: error.message };
  await auditLog(supabase, projectId, user.id, "module_context.deleted", { id: moduleContextId });
  revalidatePath(`/projects/${projectId}`);
  return {};
}
