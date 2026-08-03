/**
 * Test-run executor: consumes a TestExecutionJob, drives Playwright,
 * captures evidence (screenshot, video, trace), writes test_results and
 * updates test_runs counters.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, firefox, type Browser, type BrowserContext } from "playwright";
import { decryptCredential } from "@ai-qa/shared/crypto";
import type { TestExecutionJob, TestExecutionJobResult, TestStep } from "@ai-qa/shared";
import { db } from "./db.js";
import { config } from "./config.js";
import { uploadEvidence, uploadEvidenceFile } from "./evidence.js";
import { executeStep } from "./step-interpreter.js";
import { testDrivesOwnLogin } from "./login-detection.js";

interface TestCaseRow {
  id: string;
  title: string;
  preconditions: string | null;
  steps: TestStep[];
  expected_results: string | null;
}

async function launchBrowser(kind: TestExecutionJob["browser"]): Promise<Browser> {
  // Edge is Chromium with the msedge channel; falls back to plain Chromium if unavailable.
  if (kind === "Firefox") return firefox.launch();
  if (kind === "Edge") {
    try {
      return await chromium.launch({ channel: "msedge" });
    } catch {
      console.warn("[executor] msedge channel unavailable, falling back to chromium");
      return chromium.launch();
    }
  }
  return chromium.launch();
}

/** Try to log in as the test persona if the profile has credentials. Best-effort generic form login. */
async function loginIfConfigured(
  context: BrowserContext,
  job: TestExecutionJob
): Promise<{ ok: boolean; detail: string }> {
  if (!job.userProfileId) return { ok: true, detail: "No persona configured; running unauthenticated" };

  const { data: profile } = await db
    .from("user_profiles")
    .select("username, encrypted_password, name, role")
    .eq("id", job.userProfileId)
    .single();
  if (!profile?.username || !profile.encrypted_password) {
    return { ok: true, detail: "Persona has no credentials; running unauthenticated" };
  }

  const page = await context.newPage();
  try {
    const password = decryptCredential(profile.encrypted_password);
    await page.goto(job.baseUrl, { waitUntil: "domcontentloaded" });

    const userField = page
      .getByLabel(/user(name)?|e-?mail/i)
      .or(page.getByPlaceholder(/user(name)?|e-?mail/i))
      .first();
    const passField = page
      .getByLabel(/password/i)
      .or(page.getByPlaceholder(/password/i))
      .first();

    await userField.fill(profile.username, { timeout: 10_000 });
    await passField.fill(password, { timeout: 10_000 });
    await page
      .getByRole("button", { name: /sign in|log ?in|submit/i })
      .first()
      .click({ timeout: 10_000 });
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
    return { ok: true, detail: `Logged in as persona "${profile.name}" (${profile.role})` };
  } catch (e) {
    // Never include credential values in error output
    return { ok: false, detail: `Login as persona "${profile.name}" failed: ${(e as Error).message.split("\n")[0]}` };
  } finally {
    await page.close();
  }
}

export async function executeRun(job: TestExecutionJob): Promise<TestExecutionJobResult> {
  const counts = { passed: 0, failed: 0, blocked: 0 };

  await db.from("test_runs").update({ status: "running" }).eq("id", job.runId);

  const { data: testCases, error: tcError } = await db
    .from("test_cases")
    .select("id, title, preconditions, steps, expected_results")
    .in("id", job.testCaseIds);
  if (tcError || !testCases?.length) {
    await db
      .from("test_runs")
      .update({ status: "failed", completed_at: new Date().toISOString() })
      .eq("id", job.runId);
    throw new Error(`Could not load test cases for run ${job.runId}: ${tcError?.message ?? "none found"}`);
  }

  const browser = await launchBrowser(job.browser);
  const videoDir = await mkdtemp(join(tmpdir(), "aiqa-video-"));

  try {
    for (const tc of testCases as TestCaseRow[]) {
      const outcome = await runSingleTest(browser, videoDir, job, tc);
      counts[outcome] += 1;
    }
  } finally {
    await browser.close();
    await rm(videoDir, { recursive: true, force: true });
  }

  await db
    .from("test_runs")
    .update({ status: "completed", completed_at: new Date().toISOString(), ...counts })
    .eq("id", job.runId);

  await db.from("audit_logs").insert({
    project_id: job.projectId,
    actor_type: "system",
    action: "test_run.completed",
    detail: { run_id: job.runId, ...counts },
  });

  // If this run belongs to an exploration, hand off report compilation to the AI service.
  const { data: exploration } = await db
    .from("explorations")
    .select("id")
    .eq("run_id", job.runId)
    .maybeSingle();
  if (exploration) {
    const { Queue } = await import("bullmq");
    const { default: IORedis } = await import("ioredis");
    const { QUEUE_NAMES } = await import("@ai-qa/shared/queue");
    const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
    const aiQueue = new Queue(QUEUE_NAMES.aiTasks, { connection });
    await aiQueue.add("report", {
      kind: "compile-exploration-report",
      explorationId: exploration.id,
      projectId: job.projectId,
    });
    await aiQueue.close();
    await connection.quit();
  }

  return { runId: job.runId, ...counts };
}

async function runSingleTest(
  browser: Browser,
  videoDir: string,
  job: TestExecutionJob,
  tc: TestCaseRow
): Promise<"passed" | "failed" | "blocked"> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: videoDir, size: { width: 1280, height: 720 } },
  });
  await context.tracing.start({ screenshots: true, snapshots: true });

  const stepLog: string[] = [];
  let status: "passed" | "failed" | "blocked" = "passed";
  let failureDetail = "";

  // Skip persona auto-login for tests that drive login themselves (spec §3.4:
  // the test IS the login flow — pre-authenticating would remove the form).
  const login =
    testDrivesOwnLogin(tc)
      ? { ok: true, detail: `Persona auto-login skipped — this test drives the login flow itself.` }
      : await loginIfConfigured(context, job);
  stepLog.push(login.detail);

  const page = await context.newPage();

  if (!login.ok) {
    // Cannot establish the precondition (authenticated session) → blocked, not failed
    status = "blocked";
    failureDetail = login.detail;
  } else {
    try {
      await page.goto(job.baseUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
    } catch (e) {
      status = "blocked";
      failureDetail = `Could not reach application at ${job.baseUrl}: ${(e as Error).message.split("\n")[0]}`;
    }

    if (status === "passed") {
      const deadline = Date.now() + config.testTimeoutMs;
      for (const step of tc.steps ?? []) {
        if (Date.now() > deadline) {
          status = "failed";
          failureDetail = `Test exceeded the ${config.testTimeoutMs / 1000}s time limit at step ${step.order}.`;
          break;
        }
        const result = await executeStep(page, step, job.baseUrl);
        stepLog.push(`Step ${step.order}: ${result.detail}`);
        if (!result.ok) {
          status = "failed";
          failureDetail = `Step ${step.order} ("${step.action}"): ${result.detail}`;
          break;
        }
      }
    }
  }

  // --- Evidence capture ---
  const prefix = `tc-${tc.id}`;
  let screenshotPath: string | null = null;
  let tracePath: string | null = null;
  let videoPath: string | null = null;

  try {
    const shot = await page.screenshot({ fullPage: true }).catch(() => null);
    if (shot) {
      screenshotPath = await uploadEvidence(job.projectId, job.runId, `${prefix}-final.png`, shot, "image/png");
    }

    const traceLocal = join(videoDir, `${prefix}-trace.zip`);
    await context.tracing.stop({ path: traceLocal });
    tracePath = await uploadEvidenceFile(job.projectId, job.runId, `${prefix}-trace.zip`, traceLocal, "application/zip");

    const video = page.video();
    await page.close();
    await context.close(); // finalizes video file
    if (video) {
      const videoLocal = await video.path().catch(() => null);
      if (videoLocal) {
        videoPath = await uploadEvidenceFile(job.projectId, job.runId, `${prefix}-video.webm`, videoLocal, "video/webm");
      }
    }
  } catch (e) {
    console.error(`[executor] evidence capture issue for ${tc.id}: ${(e as Error).message}`);
    await context.close().catch(() => {});
  }

  await db.from("test_results").insert({
    run_id: job.runId,
    test_case_id: tc.id,
    status,
    expected: tc.expected_results,
    actual:
      status === "passed"
        ? `All ${tc.steps?.length ?? 0} steps completed.\n${stepLog.join("\n")}`
        : `${failureDetail}\n\nExecution log:\n${stepLog.join("\n")}`,
    screenshot_url: screenshotPath,
    video_url: videoPath,
    trace_url: tracePath,
  });

  return status;
}
