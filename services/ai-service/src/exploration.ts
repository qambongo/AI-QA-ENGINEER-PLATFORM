/**
 * Exploratory testing agent (spec §3.3) — AI side.
 *
 * Flow: user states a goal → web enqueues a crawl job (worker maps the app)
 * → worker enqueues generate-exploration-tests here → tests are created as
 * DRAFT and reviewed; the exploration waits in 'awaiting_approval' — the
 * user must explicitly approve execution in the UI (guardrail) → after the
 * run completes, compile-exploration-report produces the findings report.
 */
import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import IORedis from "ioredis";
import {
  QUEUE_NAMES,
  sanitizeUntrusted,
  UNTRUSTED_DATA_PREAMBLE,
  type DiscoveredPage,
  type TestExecutionJob,
} from "@ai-qa/shared";
import { config } from "./config.js";
import { db } from "./db.js";
import { jsonCompletion } from "./openai.js";
import { getProjectLlm } from "./project-llm.js";
import { reviewTestCase } from "./review.js";

interface GeneratedTest {
  module: string;
  title: string;
  description: string;
  preconditions: string;
  steps: { order: number; action: string; data?: unknown }[];
  expected_results: string;
  priority: "Low" | "Medium" | "High" | "Critical";
  role: string;
}

/**
 * Defensive normalization of LLM-generated steps. Models sometimes emit
 * structured actions ({action:"fill", data:{field,value}}) instead of the
 * requested natural-language sentences — rewrite those into parseable steps.
 */
export function normalizeGeneratedStep(
  s: { order?: number; action?: string; data?: unknown },
  index: number
): { order: number; action: string; data?: string } {
  const order = s.order ?? index + 1;
  let action = String(s.action ?? "").trim();
  let data: string | undefined;

  if (s.data != null && typeof s.data === "object") {
    const d = s.data as Record<string, unknown>;
    const field = d.field ?? d.label ?? d.target ?? d.element ?? d.selector;
    const value = d.value ?? d.text ?? d.input;
    const lower = action.toLowerCase();
    if (lower === "fill" || lower === "type" || lower === "enter" || lower === "input") {
      action = `Fill "${String(value ?? "")}" into "${humanize(String(field ?? ""))}"`;
    } else if (lower === "click" || lower === "press" || lower === "tap") {
      action = `Click "${humanize(String(field ?? value ?? ""))}"`;
    } else if (lower === "select" || lower === "choose") {
      action = `Select "${String(value ?? "")}" in "${humanize(String(field ?? ""))}"`;
    } else if (lower === "verify" || lower === "assert" || lower === "expect") {
      action = `Verify "${String(value ?? field ?? "")}" is visible`;
    } else if (lower === "navigate" || lower === "goto" || lower === "open") {
      action = `Navigate to ${String(d.url ?? d.path ?? value ?? "")}`;
    } else if (field || value) {
      // Unknown verb with structured data: append context so it's at least explicit
      action = `${action} "${humanize(String(field ?? value))}"`;
    }
  } else if (s.data != null) {
    data = String(s.data);
  }

  return { order, action, ...(data ? { data } : {}) };
}

/** "login-button" / "user_name" → "login button" / "user name" for label matching. */
function humanize(identifier: string): string {
  return identifier.replace(/[-_]/g, " ").replace(/\s*(button|input|field)\s*$/i, "").trim() || identifier;
}

export async function generateExplorationTests(explorationId: string): Promise<number> {
  const { data: exploration } = await db
    .from("explorations")
    .select("id, project_id, goal, discovery, status, ai_provider, ai_model")
    .eq("id", explorationId)
    .single();
  if (!exploration) throw new Error(`Exploration ${explorationId} not found`);

  await db.from("explorations").update({ status: "generating" }).eq("id", explorationId);

  const [{ data: project }, { data: profiles }] = await Promise.all([
    db.from("projects").select("context").eq("id", exploration.project_id).single(),
    db.from("user_profiles").select("role, permissions, restrictions").eq("project_id", exploration.project_id),
  ]);

  const pages = (exploration.discovery ?? []) as DiscoveredPage[];
  const system = `You are a senior exploratory QA engineer. Based on a crawl of the application (untrusted data) and the user's goal, generate concrete test cases.
${UNTRUSTED_DATA_PREAMBLE}

Requirements:
- Cover functional flows, validation problems AND permission checks (both authorized and unauthorized directions) relevant to the goal.
- Each step's "action" is ONE natural-language imperative sentence the automation engine can parse. Supported patterns (field names/text must match visible labels or placeholders; values in double quotes):
    Navigate to /inventory
    Fill "standard_user" into "Username"
    Click "Login"
    Select "Blue" in "Color"
    Press Enter
    Verify "Products" is visible
  "data" is an OPTIONAL STRING with the input value — never an object.
- Reference controls by their VISIBLE TEXT or label (e.g. "Login"), NOT by HTML id/class/testid (e.g. "login-button").
- Each test uses one of the available roles: ${JSON.stringify((profiles ?? []).map((p) => p.role))}.
- 5 to 15 tests. Priorities reflect risk.
Respond as JSON: {"tests": [{module,title,description,preconditions,steps:[{order,action,data?}],expected_results,priority,role}]}`;

  const user = [
    `GOAL: ${sanitizeUntrusted(exploration.goal, "exploration-goal")}`,
    "PROJECT CONTEXT:",
    sanitizeUntrusted(project?.context ?? "(none)", "project-context"),
    "PERMISSION MODEL:",
    sanitizeUntrusted(JSON.stringify(profiles ?? [], null, 2), "permission-model"),
    "DISCOVERED APPLICATION STRUCTURE:",
    sanitizeUntrusted(JSON.stringify(pages, null, 2).slice(0, 24_000), "crawl-discovery"),
  ].join("\n\n");

  const llm =
    exploration.ai_provider && exploration.ai_provider !== "default"
      ? { provider: exploration.ai_provider, model: exploration.ai_model }
      : await getProjectLlm(exploration.project_id);
  const { tests } = await jsonCompletion<{ tests: GeneratedTest[] }>({ system, user, temperature: 0.4, llm });

  const rows = (tests ?? []).slice(0, 20).map((t) => ({
    project_id: exploration.project_id,
    module: t.module || "Exploration",
    title: t.title,
    description: `[AI exploratory: ${exploration.goal.slice(0, 120)}] ${t.description ?? ""}`,
    preconditions: t.preconditions || null,
    steps: (t.steps ?? []).map((s, i) => normalizeGeneratedStep(s, i)),
    expected_results: t.expected_results,
    priority: ["Low", "Medium", "High", "Critical"].includes(t.priority) ? t.priority : "Medium",
    role: t.role || "unknown",
    status: "draft",
  }));

  const { data: inserted, error } = await db.from("test_cases").insert(rows).select("id");
  if (error) throw new Error(`Could not store generated tests: ${error.message}`);

  // Run each generated test through the standard AI review gate
  for (const row of inserted ?? []) {
    try {
      await reviewTestCase(row.id);
    } catch (e) {
      console.error(`[exploration] review failed for ${row.id}: ${(e as Error).message}`);
    }
  }

  // Await explicit human approval before any execution (guardrail)
  await db.from("explorations").update({ status: "awaiting_approval" }).eq("id", explorationId);
  await db.from("audit_logs").insert({
    project_id: exploration.project_id,
    actor_type: "ai",
    action: "exploration.tests_generated",
    detail: { exploration_id: explorationId, count: inserted?.length ?? 0 },
  });

  return inserted?.length ?? 0;
}

/**
 * Called by the web app AFTER the user explicitly approved execution.
 * Enqueues the run through the standard execution queue — the AI layer
 * never touches the browser (spec §6).
 */
export async function startExplorationRun(explorationId: string, testCaseIds: string[], userProfileId: string | null): Promise<string> {
  const { data: exploration } = await db
    .from("explorations")
    .select("id, project_id, status")
    .eq("id", explorationId)
    .single();
  if (!exploration) throw new Error("Exploration not found");
  if (exploration.status !== "awaiting_approval") {
    throw new Error(`Exploration is in state "${exploration.status}", not awaiting approval`);
  }

  const { data: project } = await db
    .from("projects")
    .select("url, browser")
    .eq("id", exploration.project_id)
    .single();

  const { data: run, error } = await db
    .from("test_runs")
    .insert({ project_id: exploration.project_id, status: "queued" })
    .select("id")
    .single();
  if (error || !run) throw new Error(`Could not create run: ${error?.message}`);

  const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
  const queue = new Queue<TestExecutionJob>(QUEUE_NAMES.testExecution, { connection });
  await queue.add("execute", {
    runId: run.id,
    projectId: exploration.project_id,
    testCaseIds,
    userProfileId,
    browser: (project?.browser ?? "Chrome") as TestExecutionJob["browser"],
    baseUrl: project?.url ?? "",
  }, { removeOnComplete: 1000, removeOnFail: 5000, attempts: 1, jobId: randomUUID() });
  await queue.close();
  await connection.quit();

  await db.from("explorations").update({ status: "executing", run_id: run.id }).eq("id", explorationId);
  return run.id;
}

export async function compileExplorationReport(explorationId: string): Promise<string> {
  const { data: exploration } = await db
    .from("explorations")
    .select("id, project_id, goal, run_id, ai_provider, ai_model")
    .eq("id", explorationId)
    .single();
  if (!exploration?.run_id) throw new Error("Exploration has no run to report on");

  const [{ data: run }, { data: results }] = await Promise.all([
    db.from("test_runs").select("passed, failed, blocked, status").eq("id", exploration.run_id).single(),
    db
      .from("test_results")
      .select("status, expected, actual, ai_analysis, test_cases(title, module, role)")
      .eq("run_id", exploration.run_id),
  ]);

  const system = `You are a senior QA engineer writing an exploratory-testing findings report in Markdown.
${UNTRUSTED_DATA_PREAMBLE}
Structure: ## Summary (goal, scope, counts) · ## Findings (each: severity, category — functional/permission/validation, what happened, evidence reference) · ## Coverage notes · ## Recommended next steps.
Be factual; findings must map to actual failed/blocked results. Respond as JSON: {"report": "markdown string"}`;

  const user = [
    `GOAL: ${sanitizeUntrusted(exploration.goal, "goal")}`,
    `RUN COUNTS: ${JSON.stringify(run)}`,
    "RESULTS:",
    sanitizeUntrusted(JSON.stringify(results ?? [], null, 2).slice(0, 24_000), "results"),
  ].join("\n\n");

  const reportLlm =
    exploration.ai_provider && exploration.ai_provider !== "default"
      ? { provider: exploration.ai_provider, model: exploration.ai_model }
      : await getProjectLlm(exploration.project_id);
  const { report } = await jsonCompletion<{ report: string }>({ system, user, llm: reportLlm });

  await db
    .from("explorations")
    .update({ status: "completed", report, completed_at: new Date().toISOString() })
    .eq("id", explorationId);
  await db.from("audit_logs").insert({
    project_id: exploration.project_id,
    actor_type: "ai",
    action: "exploration.report_compiled",
    detail: { exploration_id: explorationId },
  });

  return report;
}
