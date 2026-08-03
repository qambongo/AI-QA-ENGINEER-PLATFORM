"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptCredential } from "@ai-qa/shared/crypto";
import { userProfileCreateSchema, userProfileUpdateSchema } from "@ai-qa/shared";

/**
 * Test-persona (user_profiles) actions.
 * Passwords are encrypted with AES-256-GCM before storage, written via the
 * service-role client because the encrypted_password column is revoked from
 * client roles. Plaintext is NEVER returned to the browser.
 */

async function requireMembership(projectId: string) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: membership } = await supabase
    .from("project_members")
    .select("project_id")
    .eq("project_id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!membership) {
    throw new Error("Not a member of this project");
  }
  return { supabase, user };
}

export async function createUserProfile(projectId: string, formData: FormData): Promise<{ error?: string }> {
  const { supabase, user } = await requireMembership(projectId);

  const parsed = userProfileCreateSchema.safeParse({
    name: formData.get("name"),
    role: formData.get("role"),
    username: formData.get("username") || null,
    password: formData.get("password") || null,
    permissions: splitList(formData.get("permissions")),
    restrictions: splitList(formData.get("restrictions")),
  });
  if (!parsed.success) {
    return { error: parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ") };
  }

  const { password, ...rest } = parsed.data;
  const admin = createAdminClient();
  const { error } = await admin.from("user_profiles").insert({
    project_id: projectId,
    ...rest,
    encrypted_password: password ? encryptCredential(password) : null,
  });
  if (error) return { error: error.message };

  await supabase.from("audit_logs").insert({
    project_id: projectId,
    actor_user_id: user.id,
    actor_type: "user",
    action: "user_profile.created",
    detail: { name: rest.name, role: rest.role },
  });
  revalidatePath(`/projects/${projectId}`);
  return {};
}

export async function updateUserProfile(
  projectId: string,
  profileId: string,
  formData: FormData
): Promise<{ error?: string }> {
  const { supabase, user } = await requireMembership(projectId);

  const parsed = userProfileUpdateSchema.safeParse({
    name: formData.get("name") ?? undefined,
    role: formData.get("role") ?? undefined,
    username: formData.has("username") ? (formData.get("username") as string) : undefined,
    password: formData.get("password") ? (formData.get("password") as string) : undefined,
    permissions: formData.has("permissions") ? splitList(formData.get("permissions")) : undefined,
    restrictions: formData.has("restrictions") ? splitList(formData.get("restrictions")) : undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ") };
  }

  const { password, ...rest } = parsed.data;
  const update: Record<string, unknown> = { ...rest };
  if (password) {
    update.encrypted_password = encryptCredential(password);
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("user_profiles")
    .update(update)
    .eq("id", profileId)
    .eq("project_id", projectId);
  if (error) return { error: error.message };

  await supabase.from("audit_logs").insert({
    project_id: projectId,
    actor_user_id: user.id,
    actor_type: "user",
    action: "user_profile.updated",
    detail: { profile_id: profileId, password_changed: Boolean(password) },
  });
  revalidatePath(`/projects/${projectId}`);
  return {};
}

export async function deleteUserProfile(projectId: string, profileId: string): Promise<{ error?: string }> {
  const { supabase, user } = await requireMembership(projectId);
  const { error } = await supabase
    .from("user_profiles")
    .delete()
    .eq("id", profileId)
    .eq("project_id", projectId);
  if (error) return { error: error.message };
  await supabase.from("audit_logs").insert({
    project_id: projectId,
    actor_user_id: user.id,
    actor_type: "user",
    action: "user_profile.deleted",
    detail: { profile_id: profileId },
  });
  revalidatePath(`/projects/${projectId}`);
  return {};
}

function splitList(value: FormDataEntryValue | null): string[] {
  if (!value || typeof value !== "string") return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
