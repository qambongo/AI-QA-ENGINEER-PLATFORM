/**
 * AI failure analysis (spec §5.6): correlates the failed result's evidence
 * (expected vs actual, execution log) with project/permission context and
 * writes a plain-language root-cause note onto the result row.
 */
import { sanitizeUntrusted, UNTRUSTED_DATA_PREAMBLE } from "@ai-qa/shared";
import { db } from "./db.js";
import { jsonCompletion } from "./openai.js";
import { getProjectLlm } from "./project-llm.js";

interface AnalysisResponse {
  root_cause: string;
  category: "app-bug" | "permission" | "test-data" | "environment" | "test-design" | "unknown";
  confidence: "high" | "medium" | "low";
  suggested_action: string;
}

export async function analyzeFailure(resultId: string): Promise<string> {
  const { data: result, error } = await db
    .from("test_results")
    .select("id, run_id, status, expected, actual, test_case_id, test_runs(project_id)")
    .eq("id", resultId)
    .single();
  if (error || !result) throw new Error(`Result ${resultId} not found`);
  if (result.status === "passed") return "Test passed; no analysis needed.";

  const projectId = (result.test_runs as unknown as { project_id: string }).project_id;

  const [{ data: tc }, { data: profiles }] = await Promise.all([
    result.test_case_id
      ? db.from("test_cases").select("title, module, role, steps, preconditions").eq("id", result.test_case_id).single()
      : Promise.resolve({ data: null }),
    db.from("user_profiles").select("role, permissions, restrictions").eq("project_id", projectId),
  ]);

  const system = `You are a senior QA engineer investigating a test failure.
${UNTRUSTED_DATA_PREAMBLE}

Given the test definition, the execution log (expected vs actual), and the role/permission model, produce a root-cause hypothesis. Typical categories:
- permission: the persona lacked a required permission (e.g. 403, missing button, blocked action)
- app-bug: application behaved incorrectly
- test-data: missing precondition data (customer, product, etc.)
- environment: app unreachable, timeouts, infrastructure
- test-design: ambiguous/unsupported step phrasing, wrong expectations

Respond as JSON: {"root_cause": "2-4 sentence plain-language explanation", "category": "...", "confidence": "high|medium|low", "suggested_action": "one concrete next step"}`;

  const user = [
    "TEST CASE:",
    sanitizeUntrusted(JSON.stringify(tc ?? {}, null, 2), "test-case"),
    "RESULT:",
    sanitizeUntrusted(
      JSON.stringify({ status: result.status, expected: result.expected, actual: result.actual }, null, 2),
      "execution-result"
    ),
    "ROLE/PERMISSION MODEL:",
    sanitizeUntrusted(JSON.stringify(profiles ?? [], null, 2), "permission-model"),
  ].join("\n\n");

  const analysis = await jsonCompletion<AnalysisResponse>({ system, user, llm: await getProjectLlm(projectId) });

  const note = `[${analysis.category}, ${analysis.confidence} confidence] ${analysis.root_cause}\n\nSuggested action: ${analysis.suggested_action}`;

  await db.from("test_results").update({ ai_analysis: note }).eq("id", resultId);
  await db.from("audit_logs").insert({
    project_id: projectId,
    actor_type: "ai",
    action: "test_result.analyzed",
    detail: { result_id: resultId, category: analysis.category, confidence: analysis.confidence },
  });

  return note;
}
