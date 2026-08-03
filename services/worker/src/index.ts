/**
 * Playwright worker entrypoint. Consumes test-execution jobs from BullMQ.
 * This is the ONLY module that touches browsers — the web app and AI layer
 * communicate with it exclusively through the queue (spec §6).
 */
import { Worker } from "bullmq";
import IORedis from "ioredis";
import { QUEUE_NAMES, type ExplorationCrawlJob, type TestExecutionJob } from "@ai-qa/shared/queue";
import { config } from "./config.js";
import { executeRun } from "./executor.js";
import { executeCrawl } from "./crawler.js";

const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });

const worker = new Worker<TestExecutionJob>(
  QUEUE_NAMES.testExecution,
  async (job) => {
    console.log(`[worker] run ${job.data.runId}: ${job.data.testCaseIds.length} test case(s)`);
    return executeRun(job.data);
  },
  { connection, concurrency: config.concurrency }
);

const crawlWorker = new Worker<ExplorationCrawlJob>(
  QUEUE_NAMES.explorationCrawl,
  async (job) => {
    console.log(`[worker] crawl ${job.data.explorationId} (max ${job.data.maxPages} pages)`);
    return { pages: await executeCrawl(job.data) };
  },
  { connection: new IORedis(config.redisUrl, { maxRetriesPerRequest: null }), concurrency: 1 }
);
crawlWorker.on("failed", async (job, err) => {
  console.error(`[worker] crawl ${job?.data.explorationId} failed: ${err.message}`);
  if (job) {
    const { db } = await import("./db.js");
    await db.from("explorations").update({ status: "failed" }).eq("id", job.data.explorationId);
  }
});

worker.on("completed", (job, result) => {
  console.log(`[worker] run ${job.data.runId} completed:`, result);
});

worker.on("failed", (job, err) => {
  console.error(`[worker] run ${job?.data.runId} failed: ${err.message}`);
});

console.log(`[worker] listening on queue "${QUEUE_NAMES.testExecution}" (concurrency ${config.concurrency})`);

async function shutdown() {
  console.log("[worker] shutting down…");
  await worker.close();
  await crawlWorker.close();
  await connection.quit();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
