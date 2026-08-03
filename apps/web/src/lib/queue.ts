import "server-only";
import { Queue } from "bullmq";
import IORedis from "ioredis";
import { QUEUE_NAMES, type TestExecutionJob } from "@ai-qa/shared/queue";

/**
 * Queue producer (server-side only). The web app and AI layer enqueue jobs
 * here; only the Playwright worker consumes them (spec §6).
 */

let queue: Queue<TestExecutionJob> | null = null;

export function getExecutionQueue(): Queue<TestExecutionJob> {
  if (!queue) {
    const connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    queue = new Queue<TestExecutionJob>(QUEUE_NAMES.testExecution, { connection });
  }
  return queue;
}

export async function enqueueTestExecution(job: TestExecutionJob): Promise<void> {
  await getExecutionQueue().add("execute", job, {
    removeOnComplete: 1000,
    removeOnFail: 5000,
    attempts: 1, // test runs are not retried automatically; a failed run is a result
  });
}
