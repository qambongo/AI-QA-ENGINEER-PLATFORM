/**
 * AI Test Case Review — pre-execution gate (spec §3.2).
 *
 * Checks: quality, ambiguity, permission, dependency.
 * Hard rules enforced here:
 *  1. Never assume missing requirements — open a clarification instead.
 *  2. Never modify test intent (this engine only reports; it never edits tests).
 *  3. Ambiguity or permission conflict → verdict 'blocked' + clarification row;
 *     the test cannot run until a human answers.
 *
 * Permission conflicts are detected DETERMINISTICALLY from the
 * Users × Roles × Permissions × Restrictions model first; the LLM adds
 * semantic findings on top but cannot un-block a deterministic conflict.
 */
import { sanitizeUntrusted, UNTRUSTED_DATA_PREAMBLE } from "@ai-qa/shared";
import type { TestStep } from "@ai-qa/shared";
import { db } from "./db.js";
import { jsonCompletion, type LlmSelection } from "./openai.js";

export interface ReviewFinding {
  category: "quality" | "ambiguity" | "permission" | "dependency";
  severity: "info" | "warning" | "blocking";
  message: string;
  suggestion?: string;
}

export interface ReviewResult {
  verdict: "pass" | "flagged" | "blocked";
  findings: ReviewFinding[];
  reasoning: string;
  clarificationIds: string[];
}

interface TestCaseRow {
  id: string;
  project_id: string;
  module: string | null;
  title: string;
  description: string | null;
  preconditions: string | null;
  steps: TestStep[];
  expected_results: string | null;
  role: string | null;
}

interface ProfileRow {
  name: string;
  role: string;
  permissions: string[];
  restrictions: string[];
}

/** Action words that suggest a permission-relevant operation. */
const ACTION_KEYWORDS =
  /\b(create|add|new|delete|remove|edit|update|modify|approve|reject|export|import|assign|publish|archive)\b/i;

function normalize(s: string): string {
  return s.toLowerCase().replace(/[_\-]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Deterministic permission analysis: if the test's role has an explicit
 * restriction that matches an action in the steps/title, that's a conflict —
 * unless the test is clearly a negative test (expects denial).
 */
export function detectPermissionConflicts(tc: TestCaseRow, profiles: ProfileRow[]): ReviewFinding[] {
  if (!tc.role) {
    return [
      {
        category: "permission",
        severity: "blocking",
        message: "Test case has no role assigned, so permission requirements cannot be verified.",
        suggestion: "Assign the role this test should run as.",
      },
    ];
  }

  const profile = profiles.find((p) => normalize(p.role) === normalize(tc.role!));
  if (!profile) {
    return [
      {
        category: "permission",
        severity: "blocking",
        message: `No test user profile exists for role "${tc.role}". The test cannot be executed as this role.`,
        suggestion: `Create a test user profile with role "${tc.role}" in project settings.`,
      },
    ];
  }

  const testText = normalize(
    [tc.title, tc.description ?? "", ...(tc.steps ?? []).map((s) => s.action)].join(" ")
  );
  const expectsDenial =
    /\b(cannot|can't|should not|shouldn't|denied|blocked|forbidden|unauthorized|not allowed|permission error|403)\b/i.test(
      `${tc.title} ${tc.description ?? ""} ${tc.expected_results ?? ""}`
    );

  const findings: ReviewFinding[] = [];
  for (const restriction of profile.restrictions) {
    const r = normalize(restriction);
    const words = r.split(" ").filter((w) => w.length > 2);
    const mentioned = words.length > 0 && words.every((w) => testText.includes(w));
    if (mentioned && ACTION_KEYWORDS.test(testText)) {
      if (expectsDenial) {
        findings.push({
          category: "permission",
          severity: "info",
          message: `Negative test detected: role "${profile.role}" is restricted from "${restriction}" and the test expects the action to be denied. This is a valid unauthorized-access test.`,
        });
      } else {
        findings.push({
          category: "permission",
          severity: "blocking",
          message: `Role "${profile.role}" has an explicit restriction "${restriction}", but this test attempts that action and expects it to succeed. Either the test intent is wrong, the role is wrong, or the restriction list is outdated.`,
          suggestion:
            "Confirm: should this run as a different role, is it meant to be a negative (access-denied) test, or should the profile's restrictions be updated?",
        });
      }
    }
  }
  return findings;
}

interface LlmReviewResponse {
  findings: ReviewFinding[];
  summary: string;
}

async function llmReview(tc: TestCaseRow, projectContext: string, moduleContext: string, llm?: LlmSelection): Promise<LlmReviewResponse> {
  const system = `You are a senior QA engineer reviewing a test case BEFORE execution.
${UNTRUSTED_DATA_PREAMBLE}

Evaluate exactly four categories:
1. quality — missing/vague steps, missing expected results, unverifiable outcomes, formatting problems.
2. ambiguity — steps a tester could interpret multiple ways (e.g. "Click Submit" when the flow has several submit points, unspecified data values, unclear navigation).
3. permission — role/action mismatches beyond explicit restrictions (use the module context).
4. dependency — implicit preconditions NOT listed in the preconditions field (e.g. creating an invoice requires an existing customer).

Severity rules:
- "blocking": the test cannot be executed reliably without human clarification (ambiguity that forces a guess, permission conflict, missing hard dependency).
- "warning": should be fixed but execution is possible.
- "info": observation only.

NEVER propose rewriting the test yourself; suggest what the human should clarify.
Respond as JSON: {"findings": [{"category","severity","message","suggestion"?}], "summary": "one-paragraph plain-language assessment"}`;

  const user = [
    "PROJECT CONTEXT:",
    sanitizeUntrusted(projectContext || "(none provided)", "project-context"),
    "MODULE CONTEXT:",
    sanitizeUntrusted(moduleContext || "(none provided)", "module-context"),
    "TEST CASE:",
    sanitizeUntrusted(
      JSON.stringify(
        {
          module: tc.module,
          title: tc.title,
          description: tc.description,
          preconditions: tc.preconditions,
          steps: tc.steps,
          expected_results: tc.expected_results,
          role: tc.role,
        },
        null,
        2
      ),
      "test-case"
    ),
  ].join("\n\n");

  return jsonCompletion<LlmReviewResponse>({ system, user, llm });
}

export async function reviewTestCase(testCaseId: string): Promise<ReviewResult> {
  const { data: tc, error } = await db
    .from("test_cases")
    .select("id, project_id, module, title, description, preconditions, steps, expected_results, role")
    .eq("id", testCaseId)
    .single();
  if (error || !tc) throw new Error(`Test case ${testCaseId} not found: ${error?.message}`);

  const [{ data: project }, { data: moduleCtx }, { data: profiles }] = await Promise.all([
    db.from("projects").select("context, ai_provider, ai_model").eq("id", tc.project_id).single(),
    tc.module
      ? db.from("module_contexts").select("context").eq("project_id", tc.project_id).eq("module_name", tc.module).maybeSingle()
      : Promise.resolve({ data: null }),
    db.from("user_profiles").select("name, role, permissions, restrictions").eq("project_id", tc.project_id),
  ]);

  // 1) Deterministic permission analysis (authoritative)
  const permissionFindings = detectPermissionConflicts(tc as TestCaseRow, (profiles ?? []) as ProfileRow[]);

  // 2) LLM semantic review
  let llmFindings: ReviewFinding[] = [];
  let summary = "";
  try {
    const llm = await llmReview(tc as TestCaseRow, project?.context ?? "", (moduleCtx as { context?: string } | null)?.context ?? "", {
      provider: project?.ai_provider,
      model: project?.ai_model,
    });
    llmFindings = (llm.findings ?? []).filter(
      (f) =>
        ["quality", "ambiguity", "permission", "dependency"].includes(f.category) &&
        ["info", "warning", "blocking"].includes(f.severity)
    );
    summary = llm.summary ?? "";
  } catch (e) {
    llmFindings = [
      {
        category: "quality",
        severity: "warning",
        message: `AI semantic review unavailable (${(e as Error).message}). Only deterministic checks were applied.`,
      },
    ];
  }

  const findings = [...permissionFindings, ...llmFindings];
  const blocking = findings.filter((f) => f.severity === "blocking");
  const warnings = findings.filter((f) => f.severity === "warning");

  const verdict: ReviewResult["verdict"] = blocking.length > 0 ? "blocked" : warnings.length > 0 ? "flagged" : "pass";

  const reasoning =
    verdict === "blocked"
      ? `Execution is blocked: ${blocking.length} blocking issue(s) require human clarification. ${summary}`.trim()
      : verdict === "flagged"
        ? `Executable, but ${warnings.length} issue(s) should be reviewed. ${summary}`.trim()
        : `All checks passed. ${summary}`.trim();

  // Persist review
  const { data: review } = await db
    .from("test_reviews")
    .insert({ test_case_id: tc.id, project_id: tc.project_id, verdict, findings, reasoning })
    .select("id")
    .single();

  // Open clarifications for each blocking finding — execution stays blocked until answered
  const clarificationIds: string[] = [];
  for (const f of blocking) {
    const { data: row } = await db
      .from("clarifications")
      .insert({
        project_id: tc.project_id,
        test_case_id: tc.id,
        category: f.category,
        question: f.suggestion ? `${f.message} ${f.suggestion}` : f.message,
      })
      .select("id")
      .single();
    if (row) clarificationIds.push(row.id);
  }

  // Update test status: blocked → flagged; pass → reviewed. Never auto-approve.
  await db
    .from("test_cases")
    .update({ status: verdict === "blocked" ? "flagged" : "reviewed" })
    .eq("id", tc.id);

  await db.from("audit_logs").insert({
    project_id: tc.project_id,
    actor_type: "ai",
    action: "test_case.reviewed",
    detail: { test_case_id: tc.id, review_id: review?.id, verdict, blocking: blocking.length, warnings: warnings.length },
  });

  return { verdict, findings, reasoning, clarificationIds };
}
