function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export const config = {
  port: Number(process.env.AI_SERVICE_PORT ?? 4001),
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  supabaseUrl: required("SUPABASE_URL"),
  supabaseServiceRoleKey: required("SUPABASE_SERVICE_ROLE_KEY"),
  // LLM provider/key/model are resolved in providers.ts (LLM_PROVIDER et al).
  /** Shared secret between web app and AI service (internal API auth). */
  internalApiKey: required("AI_SERVICE_API_KEY"),
} as const;
