/**
 * Application discovery crawler (spec §3.3 step 1). Maps the app's structure
 * via the accessibility tree: pages, headings, buttons, links, form fields.
 * Output is stored on the exploration row and treated as UNTRUSTED data by
 * the AI layer. On completion, enqueues test generation on the ai-tasks queue.
 */
import { Queue } from "bullmq";
import IORedis from "ioredis";
import { chromium, firefox, type Page } from "playwright";
import { decryptCredential } from "@ai-qa/shared/crypto";
import {
  QUEUE_NAMES,
  type AiTaskJob,
  type DiscoveredPage,
  type ExplorationCrawlJob,
} from "@ai-qa/shared";
import { config } from "./config.js";
import { db } from "./db.js";

async function snapshotPage(page: Page): Promise<DiscoveredPage> {
  const title = await page.title().catch(() => "");
  const headings = (
    await page.locator("h1, h2, h3").allInnerTexts().catch(() => [] as string[])
  )
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 20);
  const buttons = (
    await page.getByRole("button").allInnerTexts().catch(() => [] as string[])
  )
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 40);
  const links = await page
    .locator("a[href]")
    .evaluateAll((as) =>
      as
        .map((a) => ({
          text: (a.textContent ?? "").trim().slice(0, 80),
          href: a.getAttribute("href") ?? "",
        }))
        .filter((l) => l.text && l.href)
        .slice(0, 60)
    )
    .catch(() => [] as { text: string; href: string }[]);
  const formFields = await page
    .locator("input[name], select[name], textarea[name], input[aria-label], input[placeholder]")
    .evaluateAll((els) =>
      els
        .map(
          (el) =>
            el.getAttribute("aria-label") ??
            el.getAttribute("placeholder") ??
            el.getAttribute("name") ??
            ""
        )
        .filter(Boolean)
        .slice(0, 40)
    )
    .catch(() => [] as string[]);

  return { url: page.url(), title, headings, buttons, links, formFields };
}

export async function executeCrawl(job: ExplorationCrawlJob): Promise<number> {
  await db.from("explorations").update({ status: "crawling" }).eq("id", job.explorationId);

  const browser = job.browser === "Firefox" ? await firefox.launch() : await chromium.launch();
  const context = await browser.newContext();
  const origin = new URL(job.baseUrl).origin;
  const visited = new Set<string>();
  const queue: string[] = [job.baseUrl];
  const discovered: DiscoveredPage[] = [];

  try {
    // Optional persona login (same generic flow as the executor)
    if (job.userProfileId) {
      const { data: profile } = await db
        .from("user_profiles")
        .select("username, encrypted_password")
        .eq("id", job.userProfileId)
        .single();
      if (profile?.username && profile.encrypted_password) {
        const page = await context.newPage();
        try {
          await page.goto(job.baseUrl, { waitUntil: "domcontentloaded" });
          await page
            .getByLabel(/user(name)?|e-?mail/i)
            .or(page.getByPlaceholder(/user(name)?|e-?mail/i))
            .first()
            .fill(profile.username, { timeout: 8000 });
          await page
            .getByLabel(/password/i)
            .or(page.getByPlaceholder(/password/i))
            .first()
            .fill(decryptCredential(profile.encrypted_password), { timeout: 8000 });
          await page.getByRole("button", { name: /sign in|log ?in|submit/i }).first().click({ timeout: 8000 });
          await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
        } catch {
          console.warn("[crawler] persona login failed; crawling unauthenticated");
        } finally {
          await page.close();
        }
      }
    }

    const page = await context.newPage();
    while (queue.length > 0 && discovered.length < job.maxPages) {
      const url = queue.shift()!;
      const key = url.split("#")[0]!;
      if (visited.has(key)) continue;
      visited.add(key);

      try {
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
      } catch {
        continue;
      }
      const snapshot = await snapshotPage(page);
      discovered.push(snapshot);

      for (const link of snapshot.links) {
        try {
          const abs = new URL(link.href, url);
          // same-origin only; skip logout/download-ish links
          if (abs.origin === origin && !/log ?out|sign ?out|\.(pdf|zip|csv|png|jpg)$/i.test(abs.href)) {
            if (!visited.has(abs.href.split("#")[0]!)) queue.push(abs.href);
          }
        } catch {
          /* ignore malformed hrefs */
        }
      }
    }
  } finally {
    await browser.close();
  }

  await db
    .from("explorations")
    .update({ discovery: discovered })
    .eq("id", job.explorationId);

  await db.from("audit_logs").insert({
    project_id: job.projectId,
    actor_type: "system",
    action: "exploration.crawl_completed",
    detail: { exploration_id: job.explorationId, pages: discovered.length },
  });

  // Hand off to the AI service via the ai-tasks queue
  const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
  const aiQueue = new Queue<AiTaskJob>(QUEUE_NAMES.aiTasks, { connection });
  await aiQueue.add("generate", {
    kind: "generate-exploration-tests",
    explorationId: job.explorationId,
    projectId: job.projectId,
  });
  await aiQueue.close();
  await connection.quit();

  return discovered.length;
}
