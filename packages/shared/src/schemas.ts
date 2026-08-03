import { z } from "zod";

/** Zod schemas for API-boundary validation (spec §5.1, §5.3, §5.4). */

export const environmentSchema = z.enum(["Development", "QA", "Staging", "Production"]);
export const appTypeSchema = z.enum(["Web", "Mobile", "API"]);
export const browserSchema = z.enum(["Chrome", "Firefox", "Edge"]);
export const prioritySchema = z.enum(["Low", "Medium", "High", "Critical"]);

export const aiProviderSchema = z.enum([
  "default",
  "openai",
  "anthropic",
  "deepseek",
  "groq",
  "openrouter",
  "ollama",
  "custom",
]);

export const projectCreateSchema = z.object({
  name: z.string().min(1).max(200),
  url: z.string().url(),
  environment: environmentSchema,
  app_type: appTypeSchema,
  browser: browserSchema.default("Chrome"),
  context: z.string().max(20_000).optional().nullable(),
  ai_provider: aiProviderSchema.default("default"),
  ai_model: z.string().max(200).optional().nullable(),
});
export type ProjectCreateInput = z.infer<typeof projectCreateSchema>;

export const projectUpdateSchema = projectCreateSchema.partial();

export const moduleContextUpsertSchema = z.object({
  module_name: z.string().min(1).max(200),
  context: z.string().max(20_000).default(""),
});

export const userProfileCreateSchema = z.object({
  name: z.string().min(1).max(200),
  role: z.string().min(1).max(200),
  username: z.string().max(500).optional().nullable(),
  password: z.string().max(500).optional().nullable(), // plaintext in transit over TLS only; encrypted server-side before storage
  permissions: z.array(z.string().min(1)).default([]),
  restrictions: z.array(z.string().min(1)).default([]),
});
export type UserProfileCreateInput = z.infer<typeof userProfileCreateSchema>;

export const userProfileUpdateSchema = userProfileCreateSchema.partial();

export const testStepSchema = z.object({
  order: z.number().int().positive(),
  action: z.string().min(1),
  data: z.string().optional(),
});

/** Required import fields per spec §5.4. */
export const testCaseImportSchema = z.object({
  id: z.string().min(1),
  module: z.string().min(1),
  title: z.string().min(1),
  description: z.string().default(""),
  preconditions: z.string().default(""),
  steps: z.array(testStepSchema).min(1),
  expected_results: z.string().min(1),
  priority: prioritySchema,
  role: z.string().min(1),
});
export type TestCaseImport = z.infer<typeof testCaseImportSchema>;
