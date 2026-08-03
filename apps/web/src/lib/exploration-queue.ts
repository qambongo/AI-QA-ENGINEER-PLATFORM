import "server-only";
import { Queue } from "bullmq";
import IORedis from "ioredis";
import { QUEUE_NAMES, type ExplorationCrawlJob } from "@ai-qa/shared/queue";

let queue: Queue<ExplorationCrawlJob> | null = null;

function getCrawlQueue(): Queue<ExplorationCrawlJob> {
  if (!queue) {
    const connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    queue = new Queue<ExplorationCrawlJob>(QUEUE_NAMES.explorationCrawl, { connection });
  }
  return queue;
}

export async function enqueueCrawl(job: ExplorationCrawlJob): Promise<void> {
  await getCrawlQueue().add("crawl", job, { removeOnComplete: 500, removeOnFail: 1000, attempts: 1 });
}
