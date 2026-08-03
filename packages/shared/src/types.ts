/**
 * Domain types shared by web app, AI service and Playwright workers.
 * Mirrors the database schema (supabase/migrations/20260801000001).
 */

export type Environment = "Development" | "QA" | "Staging" | "Production";
export type AppType = "Web" | "Mobile" | "API";
export type Browser = "Chrome" | "Firefox" | "Edge";
export type Priority = "Low" | "Medium" | "High" | "Critical";
export type TestCaseStatus = "draft" | "reviewed" | "approved" | "flagged";
export type RunStatus = "queued" | "running" | "completed" | "failed";
export type ResultStatus = "passed" | "failed" | "blocked";

export type AiProvider =
  | "default"
  | "openai"
  | "anthropic"
  | "deepseek"
  | "groq"
  | "openrouter"
  | "ollama"
  | "custom";

export interface Project {
  id: string;
  name: string;
  url: string;
  environment: Environment;
  app_type: AppType;
  browser: Browser;
  context: string | null;
  /** LLM used for this project's AI features; 'default' = service-level env config. */
  ai_provider: AiProvider;
  ai_model: string | null;
  created_by: string | null;
  created_at: string;
}

export interface ProjectMember {
  project_id: string;
  user_id: string;
  member_role: "owner" | "member";
  created_at: string;
}

export interface ModuleContext {
  id: string;
  project_id: string;
  module_name: string;
  context: string;
  created_at: string;
  updated_at: string;
}

/** Test persona for the application under test. `encrypted_password` is never sent to the client. */
export interface UserProfile {
  id: string;
  project_id: string;
  name: string;
  role: string;
  username: string | null;
  permissions: string[];
  restrictions: string[];
}

export interface TestStep {
  order: number;
  action: string;
  data?: string;
}

export interface TestCase {
  id: string;
  project_id: string;
  module: string | null;
  title: string;
  description: string | null;
  preconditions: string | null;
  steps: TestStep[];
  expected_results: string | null;
  priority: Priority | null;
  role: string | null;
  status: TestCaseStatus;
  created_at: string;
}

export interface TestRun {
  id: string;
  project_id: string;
  started_at: string;
  completed_at: string | null;
  status: RunStatus;
  passed: number;
  failed: number;
  blocked: number;
}

export interface TestResult {
  id: string;
  run_id: string;
  test_case_id: string | null;
  status: ResultStatus;
  expected: string | null;
  actual: string | null;
  screenshot_url: string | null;
  video_url: string | null;
  trace_url: string | null;
  ai_analysis: string | null;
}
