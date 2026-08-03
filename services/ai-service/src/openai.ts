import OpenAI from "openai";
import { resolveProvider, type ResolvedProvider } from "./providers.js";

/**
 * LLM client — provider-agnostic. Any OpenAI-compatible endpoint works
 * (OpenAI, Claude, DeepSeek, Groq, OpenRouter, Ollama, custom).
 * Default comes from LLM_PROVIDER / LLM_MODEL env; each project can override
 * via its ai_provider / ai_model settings (UI). API keys stay in env only.
 */

const clientCache = new Map<string, OpenAI>();

function clientFor(resolved: ResolvedProvider): OpenAI {
  const cacheKey = `${resolved.provider.name}:${resolved.provider.baseURL ?? "openai"}`;
  let client = clientCache.get(cacheKey);
  if (!client) {
    client = new OpenAI({
      apiKey: resolved.apiKey,
      ...(resolved.provider.baseURL ? { baseURL: resolved.provider.baseURL } : {}),
    });
    clientCache.set(cacheKey, client);
  }
  return client;
}

export interface LlmSelection {
  provider?: string | null; // 'default'/null = env config
  model?: string | null;
}

/** Resolve client+model for a request, honoring per-project overrides. */
export function getLlm(selection?: LlmSelection): { client: OpenAI; model: string; providerName: string; supportsJsonMode: boolean } {
  const resolved = resolveProvider(selection?.provider, selection?.model);
  return {
    client: clientFor(resolved),
    model: resolved.model,
    providerName: resolved.provider.name,
    supportsJsonMode: resolved.provider.supportsJsonMode,
  };
}

// Default (env-config) client — used when no project override applies.
const defaultResolved = resolveProvider();
export const openai = clientFor(defaultResolved);
export const activeModel = defaultResolved.model;
export const activeProviderName = defaultResolved.provider.name;

console.log(`[llm] default provider: ${defaultResolved.provider.name}, model: ${defaultResolved.model}`);

/** Extract a JSON object even when the model wraps it in prose/code fences. */
function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) return fenced[1]!.trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) return text.slice(start, end + 1);
  return text;
}

/** Call the model expecting a JSON object; parses & returns it or throws. */
export async function jsonCompletion<T>(params: {
  system: string;
  user: string;
  temperature?: number;
  /** Per-project LLM override (ai_provider / ai_model). */
  llm?: LlmSelection;
}): Promise<T> {
  const { client, model, supportsJsonMode: useJsonMode } = getLlm(params.llm);
  const response = await client.chat.completions.create({
    model,
    temperature: params.temperature ?? 0.1,
    ...(useJsonMode ? { response_format: { type: "json_object" as const } } : {}),
    messages: [
      {
        role: "system",
        content: useJsonMode
          ? params.system
          : `${params.system}\n\nRespond with ONLY a valid JSON object — no prose, no code fences.`,
      },
      { role: "user", content: params.user },
    ],
  });
  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error("Model returned an empty response");
  return JSON.parse(useJsonMode ? content : extractJson(content)) as T;
}
