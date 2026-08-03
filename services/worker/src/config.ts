/** Worker configuration from environment. Fails fast on missing values. */

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export const config = {
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  supabaseUrl: required("SUPABASE_URL"),
  supabaseServiceRoleKey: required("SUPABASE_SERVICE_ROLE_KEY"),
  /** Parallel Playwright jobs per worker process. */
  concurrency: Number(process.env.WORKER_CONCURRENCY ?? 2),
  /** Per-test hard timeout (ms). */
  testTimeoutMs: Number(process.env.TEST_TIMEOUT_MS ?? 120_000),
  evidenceBucket: "evidence",
} as const;
