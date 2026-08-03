/**
 * AI QA Copilot (spec §3.5): project-scoped chat with function-calling into
 * project data. Read tools run freely; ACTION tools (enqueue run, approve)
 * are NOT exposed — the Copilot returns a `proposed_action` that the UI must
 * confirm explicitly before the web app performs it (spec §12: no auto-approval).
 */
import OpenAI from "openai";
import { sanitizeUntrusted, UNTRUSTED_DATA_PREAMBLE } from "@ai-qa/shared";
import { db } from "./db.js";
import { getLlm } from "./openai.js";

export interface CopilotReply {
  message: string;
  /** Action the user must explicitly confirm in the UI; never executed here. */
  proposedAction?: {
    type: "run_tests" | "review_tests" | "start_exploration";
    label: string;
    params: Record<string, unknown>;
  };
}

const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "list_test_cases",
      description: "List test cases for the project, optionally filtered by module or status.",
      parameters: {
        type: "object",
        properties: {
          module: { type: "string" },
          status: { type: "string", enum: ["draft", "reviewed", "approved", "flagged"] },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_recent_runs",
      description: "Get recent test runs with pass/fail/blocked counts.",
      parameters: { type: "object", properties: { limit: { type: "number" } } },
    },
  },
  {
    type: "function",
    function: {
      name: "get_run_failures",
      description: "Get failed/blocked results for a run, including expected vs actual and AI analysis.",
      parameters: {
        type: "object",
        properties: { run_id: { type: "string" } },
        required: ["run_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_permission_model",
      description: "Get the project's test personas with roles, permissions and restrictions.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_coverage_summary",
      description: "Summarize test coverage: test counts per module and per status.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "propose_action",
      description:
        "Propose an action (running tests, reviewing tests, starting an exploration) for the user to confirm. The action is NEVER executed automatically — the UI shows a confirmation step.",
      parameters: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["run_tests", "review_tests", "start_exploration"] },
          label: { type: "string", description: "Plain-language description of what will happen" },
          params: { type: "object" },
        },
        required: ["type", "label", "params"],
      },
    },
  },
];

async function executeTool(projectId: string, name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "list_test_cases": {
      let q = db
        .from("test_cases")
        .select("id, module, title, status, priority, role")
        .eq("project_id", projectId)
        .limit(100);
      if (typeof args.module === "string") q = q.eq("module", args.module);
      if (typeof args.status === "string") q = q.eq("status", args.status);
      return (await q).data ?? [];
    }
    case "get_recent_runs": {
      const limit = Math.min(Number(args.limit ?? 10), 50);
      return (
        await db
          .from("test_runs")
          .select("id, status, started_at, completed_at, passed, failed, blocked")
          .eq("project_id", projectId)
          .order("started_at", { ascending: false })
          .limit(limit)
      ).data ?? [];
    }
    case "get_run_failures": {
      const { data: run } = await db
        .from("test_runs")
        .select("project_id")
        .eq("id", String(args.run_id))
        .maybeSingle();
      if (!run || run.project_id !== projectId) return { error: "Run not found in this project" };
      return (
        await db
          .from("test_results")
          .select("id, status, expected, actual, ai_analysis, test_case_id")
          .eq("run_id", String(args.run_id))
          .in("status", ["failed", "blocked"])
      ).data ?? [];
    }
    case "get_permission_model":
      return (
        await db
          .from("user_profiles")
          .select("name, role, permissions, restrictions")
          .eq("project_id", projectId)
      ).data ?? [];
    case "get_coverage_summary": {
      const { data } = await db.from("test_cases").select("module, status").eq("project_id", projectId);
      const byModule: Record<string, Record<string, number>> = {};
      for (const row of data ?? []) {
        const m = row.module ?? "(no module)";
        byModule[m] = byModule[m] ?? {};
        byModule[m][row.status] = (byModule[m][row.status] ?? 0) + 1;
      }
      return byModule;
    }
    default:
      return { error: `Unknown tool ${name}` };
  }
}

export async function copilotChat(
  projectId: string,
  userId: string,
  message: string
): Promise<CopilotReply> {
  const { data: project } = await db
    .from("projects")
    .select("name, url, environment, app_type, context, ai_provider, ai_model")
    .eq("id", projectId)
    .single();
  if (!project) throw new Error("Project not found");

  const { client, model } = getLlm({ provider: project.ai_provider, model: project.ai_model });

  const system = `You are the AI QA Copilot — a senior QA engineer embedded in the project "${project.name}" (${project.app_type}, ${project.environment} environment).
${UNTRUSTED_DATA_PREAMBLE}

Project context: ${sanitizeUntrusted(project.context ?? "(none)", "project-context")}

Reasoning loop for every request: (1) identify the objective and risk category, (2) review relevant permissions/context using tools, (3) determine what tests or analysis are needed, (4) if execution is needed, use propose_action — you can NEVER run anything yourself, (5) report findings with severity and evidence.

Rules you must never break:
- Never assume missing requirements; ask the user.
- Never claim you executed something. Executions happen only after the user confirms a proposed action in the UI.
- If the user asks about permission testing, check both directions: authorized access should succeed AND unauthorized access should be blocked.
- Surface reasoning in plain language.`;

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: system },
    { role: "user", content: sanitizeUntrusted(message, "user-message") },
  ];

  let proposedAction: CopilotReply["proposedAction"];

  // Tool loop (max 6 rounds)
  for (let round = 0; round < 6; round++) {
    const response = await client.chat.completions.create({
      model,
      temperature: 0.2,
      messages,
      tools,
    });
    const choice = response.choices[0]!;
    const msg = choice.message;

    if (!msg.tool_calls?.length) {
      const reply = msg.content ?? "(no response)";
      await db.from("ai_conversations").insert({
        project_id: projectId,
        user_id: userId,
        message,
        response: reply,
      });
      return { message: reply, proposedAction };
    }

    messages.push(msg);
    for (const call of msg.tool_calls) {
      const args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
      let result: unknown;
      if (call.function.name === "propose_action") {
        proposedAction = {
          type: args.type as NonNullable<CopilotReply["proposedAction"]>["type"],
          label: String(args.label ?? ""),
          params: (args.params as Record<string, unknown>) ?? {},
        };
        result = { status: "proposed", note: "The user will see a confirmation button. Do not claim the action ran." };
      } else {
        result = await executeTool(projectId, call.function.name, args);
      }
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result).slice(0, 30_000),
      });
    }
  }

  const fallback = "I gathered project data but exceeded my reasoning budget. Please narrow the question.";
  await db.from("ai_conversations").insert({ project_id: projectId, user_id: userId, message, response: fallback });
  return { message: fallback, proposedAction };
}
