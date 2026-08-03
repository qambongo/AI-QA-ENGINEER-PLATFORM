/**
 * Multi-provider LLM registry. All listed providers expose OpenAI-compatible
 * chat-completions APIs, so a single OpenAI SDK client works for each —
 * only baseURL, key and model differ.
 *
 * Select with LLM_PROVIDER (openai | anthropic | deepseek | groq | openrouter
 * | ollama | custom). Each provider reads its own key env var, so you can
 * configure several and switch instantly.
 */

export interface ProviderConfig {
  name: string;
  baseURL: string | undefined; // undefined = OpenAI default
  apiKeyEnv: string;
  defaultModel: string;
  /** Whether the endpoint supports response_format: json_object */
  supportsJsonMode: boolean;
}

export const PROVIDERS: Record<string, ProviderConfig> = {
  openai: {
    name: "OpenAI",
    baseURL: undefined,
    apiKeyEnv: "OPENAI_API_KEY",
    defaultModel: "gpt-4o",
    supportsJsonMode: true,
  },
  anthropic: {
    name: "Anthropic (Claude)",
    baseURL: "https://api.anthropic.com/v1/",
    apiKeyEnv: "ANTHROPIC_API_KEY",
    defaultModel: "claude-sonnet-4-20250514",
    supportsJsonMode: false,
  },
  deepseek: {
    name: "DeepSeek",
    baseURL: "https://api.deepseek.com",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    defaultModel: "deepseek-chat",
    supportsJsonMode: true,
  },
  groq: {
    name: "Groq",
    baseURL: "https://api.groq.com/openai/v1",
    apiKeyEnv: "GROQ_API_KEY",
    defaultModel: "llama-3.3-70b-versatile",
    supportsJsonMode: true,
  },
  openrouter: {
    name: "OpenRouter",
    baseURL: "https://openrouter.ai/api/v1",
    apiKeyEnv: "OPENROUTER_API_KEY",
    defaultModel: "anthropic/claude-sonnet-4",
    supportsJsonMode: false,
  },
  ollama: {
    name: "Ollama (local)",
    baseURL: "http://localhost:11434/v1",
    apiKeyEnv: "OLLAMA_API_KEY", // any non-empty value works
    defaultModel: "llama3.1",
    supportsJsonMode: true,
  },
  custom: {
    name: "Custom endpoint",
    baseURL: process.env.LLM_BASE_URL,
    apiKeyEnv: "LLM_API_KEY",
    defaultModel: process.env.LLM_MODEL ?? "",
    supportsJsonMode: process.env.LLM_JSON_MODE !== "false",
  },
};

export interface ResolvedProvider {
  provider: ProviderConfig;
  apiKey: string;
  model: string;
}

/**
 * Resolve the active provider. `overrideProvider`/`overrideModel` come from a
 * project's UI settings ("default"/null fall back to service env config).
 */
export function resolveProvider(overrideProvider?: string | null, overrideModel?: string | null): ResolvedProvider {
  const requested =
    overrideProvider && overrideProvider !== "default"
      ? overrideProvider.toLowerCase()
      : (process.env.LLM_PROVIDER ?? "openai").toLowerCase();
  const key = requested;
  const provider = PROVIDERS[key];
  if (!provider) {
    throw new Error(
      `Unknown LLM_PROVIDER "${key}". Supported: ${Object.keys(PROVIDERS).join(", ")}`
    );
  }
  const apiKey = process.env[provider.apiKeyEnv] ?? (key === "ollama" ? "ollama" : "");
  if (!apiKey) {
    throw new Error(`${provider.name} selected but ${provider.apiKeyEnv} is not set`);
  }
  // Env model fallbacks only apply when the provider itself comes from env;
  // a UI-selected provider must use its own default unless a model override is given.
  const isEnvProvider = !overrideProvider || overrideProvider === "default";
  const envModel = isEnvProvider ? process.env.LLM_MODEL || process.env.OPENAI_MODEL : process.env.LLM_MODEL;
  const model = overrideModel || (isEnvProvider ? envModel : null) || provider.defaultModel;
  if (!model) throw new Error(`No model configured for provider "${key}" (set LLM_MODEL)`);
  return { provider, apiKey, model };
}
