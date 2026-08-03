import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveProvider } from "../src/providers.js";

const ENV_KEYS = [
  "LLM_PROVIDER",
  "LLM_MODEL",
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
  "ANTHROPIC_API_KEY",
  "DEEPSEEK_API_KEY",
  "OLLAMA_API_KEY",
];
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("resolveProvider", () => {
  it("defaults to OpenAI", () => {
    process.env.OPENAI_API_KEY = "sk-test";
    const r = resolveProvider();
    expect(r.provider.name).toBe("OpenAI");
    expect(r.model).toBe("gpt-4o");
    expect(r.provider.baseURL).toBeUndefined();
  });

  it("selects Anthropic with its key and default model", () => {
    process.env.LLM_PROVIDER = "anthropic";
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    const r = resolveProvider();
    expect(r.provider.baseURL).toContain("anthropic.com");
    expect(r.model).toContain("claude");
    expect(r.provider.supportsJsonMode).toBe(false);
  });

  it("selects DeepSeek", () => {
    process.env.LLM_PROVIDER = "deepseek";
    process.env.DEEPSEEK_API_KEY = "sk-ds-test";
    const r = resolveProvider();
    expect(r.provider.baseURL).toContain("deepseek.com");
    expect(r.model).toBe("deepseek-chat");
  });

  it("LLM_MODEL overrides the provider default", () => {
    process.env.LLM_PROVIDER = "deepseek";
    process.env.DEEPSEEK_API_KEY = "x";
    process.env.LLM_MODEL = "deepseek-reasoner";
    expect(resolveProvider().model).toBe("deepseek-reasoner");
  });

  it("ollama works without an explicit key", () => {
    process.env.LLM_PROVIDER = "ollama";
    const r = resolveProvider();
    expect(r.apiKey).toBe("ollama");
    expect(r.provider.baseURL).toContain("11434");
  });

  it("fails clearly when the selected provider's key is missing", () => {
    process.env.LLM_PROVIDER = "anthropic";
    expect(() => resolveProvider()).toThrow("ANTHROPIC_API_KEY");
  });

  it("fails clearly on unknown provider", () => {
    process.env.LLM_PROVIDER = "grok9000";
    expect(() => resolveProvider()).toThrow("Unknown LLM_PROVIDER");
  });

  it("does NOT leak OPENAI_MODEL env into a UI-selected provider", () => {
    process.env.OPENAI_MODEL = "gpt-4o";
    process.env.GROQ_API_KEY = "gsk-test";
    const r = resolveProvider("groq", null);
    expect(r.model).toBe("llama-3.3-70b-versatile");
  });

  it("project model override wins for UI-selected provider", () => {
    process.env.GROQ_API_KEY = "gsk-test";
    expect(resolveProvider("groq", "llama-3.1-8b-instant").model).toBe("llama-3.1-8b-instant");
  });
});
