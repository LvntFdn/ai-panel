import "server-only";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { AI_QUEUE, JOB_AI_SCAN, JOB_DIGEST_NOW, MAIL_QUEUE, OPS_QUEUE, type DigestNowJob } from "@ai-panel/mail";

const g = globalThis as unknown as { __queues?: Record<string, Queue> };

function q(name: string): Queue {
  g.__queues ??= {};
  if (!g.__queues[name]) {
    const url = process.env.REDIS_URL;
    if (!url) throw new Error("REDIS_URL tanımlı değil");
    g.__queues[name] = new Queue(name, { connection: new Redis(url, { maxRetriesPerRequest: null }) });
  }
  return g.__queues[name]!;
}

/** Firmanın sabah özetini hemen üretip gönderir (worker). */
export async function enqueueDigestNow(tenantId: string): Promise<boolean> {
  try {
    await q(OPS_QUEUE).add(JOB_DIGEST_NOW, { tenantId } satisfies DigestNowJob, { jobId: `digest-${tenantId}`, removeOnComplete: true, removeOnFail: true });
    return true;
  } catch {
    return false;
  }
}

/** Bekleyen mailleri hemen AI'dan geçir (ör. limit artırıldıktan sonra). */
export async function triggerAiScan(): Promise<void> {
  await q(AI_QUEUE).add(JOB_AI_SCAN, {}, { jobId: "ai-scan-trigger", removeOnComplete: true, removeOnFail: true }).catch(() => {});
}

export type QueueCounts = { name: string; waiting: number; active: number; delayed: number; failed: number };

export async function queueCounts(): Promise<QueueCounts[] | null> {
  try {
    return await Promise.all(
      [MAIL_QUEUE, AI_QUEUE, OPS_QUEUE].map(async (name) => {
        const c = await q(name).getJobCounts("waiting", "active", "delayed", "failed");
        return { name, waiting: c.waiting ?? 0, active: c.active ?? 0, delayed: c.delayed ?? 0, failed: c.failed ?? 0 };
      }),
    );
  } catch {
    return null;
  }
}
