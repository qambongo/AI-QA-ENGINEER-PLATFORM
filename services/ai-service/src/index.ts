/**
 * AI service entrypoint: HTTP API (called by the web app server-side) +
 * BullMQ consumer for ai-tasks. This service NEVER touches a browser —
 * exploration execution goes through the standard execution queue.
 */
import Fastify from "fastify";
import { Worker } from "bullmq";
import IORedis from "ioredis";
import { QUEUE_NAMES, type AiTaskJob } from "@ai-qa/shared/queue";
import { config } from "./config.js";
import { reviewTestCase } from "./review.js";
import { analyzeFailure } from "./failure-analysis.js";
import { copilotChat } from "./copilot.js";
import { compileExplorationReport, generateExplorationTests, startExplorationRun } from "./exploration.js";

const app = Fastify({ logger: true });

// Internal auth: the web app calls with a shared secret. Never expose this
// service to the public internet.
app.addHook("onRequest", async (req, reply) => {
  if (req.headers["x-api-key"] !== config.internalApiKey) {
    return reply.code(401).send({ error: "unauthorized" });
  }
});

app.post<{ Body: { testCaseId: string } }>("/review", async (req) => {
  return reviewTestCase(req.body.testCaseId);
});

app.post<{ Body: { resultId: string } }>("/analyze-failure", async (req) => {
  const note = await analyzeFailure(req.body.resultId);
  return { analysis: note };
});

app.post<{ Body: { projectId: string; userId: string; message: string } }>("/copilot", async (req) => {
  return copilotChat(req.body.projectId, req.body.userId, req.body.message);
});

app.post<{ Body: { explorationId: string; testCaseIds: string[]; userProfileId: string | null } }>(
  "/exploration/start-run",
  async (req) => {
    const runId = await startExplorationRun(req.body.explorationId, req.body.testCaseIds, req.body.userProfileId);
    return { runId };
  }
);

app.get("/health", async () => ({ ok: true }));

// --- ai-tasks queue consumer ---
const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
const aiWorker = new Worker<AiTaskJob>(
  QUEUE_NAMES.aiTasks,
  async (job) => {
    const { kind, explorationId } = job.data;
    if (kind === "generate-exploration-tests") {
      return { generated: await generateExplorationTests(explorationId) };
    }
    if (kind === "compile-exploration-report") {
      return { report: (await compileExplorationReport(explorationId)).slice(0, 200) };
    }
    throw new Error(`Unknown ai task: ${kind}`);
  },
  { connection, concurrency: 2 }
);
aiWorker.on("failed", async (job, err) => {
  console.error(`[ai-tasks] ${job?.data.kind} failed: ${err.message}`);
  if (job?.data.explorationId) {
    // Surface the failure to the user instead of leaving the exploration stuck
    const { db } = await import("./db.js");
    await db
      .from("explorations")
      .update({
        status: "failed",
        report: `The AI step failed: ${err.message}\n\nFix the cause (e.g. LLM provider key/quota in project settings) and start a new exploration.`,
      })
      .eq("id", job.data.explorationId);
  }
});

app.listen({ port: config.port, host: "0.0.0.0" }).then(() => {
  console.log(`[ai-service] listening on :${config.port}, consuming "${QUEUE_NAMES.aiTasks}"`);
});

async function shutdown() {
  await aiWorker.close();
  await connection.quit();
  await app.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
