/**
 * Queue contracts between the AI service / web app (producers) and
 * Playwright workers (consumers). This is the ONLY interface between
 * the AI layer and browser execution (spec §6 design principle).
 */

export const QUEUE_NAMES = {
  testExecution: "test-execution",
  /** Browser crawl jobs for exploratory testing — consumed by the Playwright worker. */
  explorationCrawl: "exploration-crawl",
  /** AI tasks (test generation from discovery, etc.) — consumed by the AI service. */
  aiTasks: "ai-tasks",
} as const;

/** Job payload to execute a set of test cases for a run. */
export interface TestExecutionJob {
  runId: string;
  projectId: string;
  testCaseIds: string[];
  /** Test persona to run as; worker resolves credentials server-side. */
  userProfileId: string | null;
  browser: "Chrome" | "Firefox" | "Edge";
  baseUrl: string;
}

export interface TestExecutionJobResult {
  runId: string;
  passed: number;
  failed: number;
  blocked: number;
}

/** Crawl job: worker maps the app structure and stores it on the exploration row. */
export interface ExplorationCrawlJob {
  explorationId: string;
  projectId: string;
  baseUrl: string;
  browser: "Chrome" | "Firefox" | "Edge";
  userProfileId: string | null;
  maxPages: number;
}

/** Discovered page snapshot produced by the crawler (untrusted content). */
export interface DiscoveredPage {
  url: string;
  title: string;
  headings: string[];
  buttons: string[];
  links: { text: string; href: string }[];
  formFields: string[];
}

/** AI task job: after crawl, generate tests; after run, compile report. */
export interface AiTaskJob {
  kind: "generate-exploration-tests" | "compile-exploration-report";
  explorationId: string;
  projectId: string;
}
