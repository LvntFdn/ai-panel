import "server-only";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { JOB_SYNC_MAILBOX, MAIL_QUEUE, type SyncMailboxJob } from "@ai-panel/mail";

const g = globalThis as unknown as { __mailQueue?: Queue };

function queue(): Queue {
  if (!g.__mailQueue) {
    const url = process.env.REDIS_URL;
    if (!url) throw new Error("REDIS_URL tanımlı değil");
    g.__mailQueue = new Queue(MAIL_QUEUE, { connection: new Redis(url, { maxRetriesPerRequest: null }) });
  }
  return g.__mailQueue;
}

/**
 * Kutuyu hemen senkron kuyruğuna alır. Aynı kutu için bekleyen/çalışan iş
 * varsa yenisi eklenmez. Redis'e ulaşılamazsa sessizce geçer: zamanlayıcı
 * zaten 2 dakika içinde alacak.
 */
export async function enqueueSync(mailboxId: string, reason: SyncMailboxJob["reason"]): Promise<boolean> {
  try {
    await queue().add(JOB_SYNC_MAILBOX, { mailboxId, reason } satisfies SyncMailboxJob, {
      jobId: `mb-${mailboxId}`,
      attempts: 3,
      backoff: { type: "exponential", delay: 30_000 },
      removeOnComplete: true,
      removeOnFail: true,
    });
    return true;
  } catch (err) {
    console.error("[queue] senkron kuyruğa alınamadı:", (err as Error).message);
    return false;
  }
}
