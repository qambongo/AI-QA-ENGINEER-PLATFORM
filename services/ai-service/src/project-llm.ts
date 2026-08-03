import { db } from "./db.js";
import type { LlmSelection } from "./openai.js";

/** Fetch a project's UI-selected LLM (ai_provider/ai_model). */
export async function getProjectLlm(projectId: string): Promise<LlmSelection> {
  const { data } = await db
    .from("projects")
    .select("ai_provider, ai_model")
    .eq("id", projectId)
    .maybeSingle();
  return { provider: data?.ai_provider ?? "default", model: data?.ai_model ?? null };
}
