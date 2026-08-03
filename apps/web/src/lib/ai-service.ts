import "server-only";

/**
 * Client for the internal AI service. Server-side only — the browser never
 * talks to the AI service directly.
 */

const BASE_URL = process.env.AI_SERVICE_URL ?? "http://localhost:4001";

async function post<T>(path: string, body: unknown): Promise<T> {
  const apiKey = process.env.AI_SERVICE_API_KEY;
  if (!apiKey) throw new Error("AI_SERVICE_API_KEY is not configured");
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`AI service ${path} failed (${res.status}): ${text.slice(0, 300)}`);
  }
  return res.json() as Promise<T>;
}

export interface ReviewFinding {
  category: "quality" | "ambiguity" | "permission" | "dependency";
  severity: "info" | "warning" | "blocking";
  message: string;
  suggestion?: string;
}

export interface ReviewResponse {
  verdict: "pass" | "flagged" | "blocked";
  findings: ReviewFinding[];
  reasoning: string;
  clarificationIds: string[];
}

export function requestReview(testCaseId: string) {
  return post<ReviewResponse>("/review", { testCaseId });
}

export function requestFailureAnalysis(resultId: string) {
  return post<{ analysis: string }>("/analyze-failure", { resultId });
}

export interface CopilotResponse {
  message: string;
  proposedAction?: {
    type: "run_tests" | "review_tests" | "start_exploration";
    label: string;
    params: Record<string, unknown>;
  };
}

export function requestCopilot(projectId: string, userId: string, message: string) {
  return post<CopilotResponse>("/copilot", { projectId, userId, message });
}

export function requestExplorationRun(explorationId: string, testCaseIds: string[], userProfileId: string | null) {
  return post<{ runId: string }>("/exploration/start-run", { explorationId, testCaseIds, userProfileId });
}
