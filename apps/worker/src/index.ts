import { Queue, Worker, type Job } from "bullmq";
import { and, createDb, eq, mailboxes, or, sql } from "@ai-panel/db";
import { describeImapError, JOB_SYNC_ALL, JOB_SYNC_MAILBOX, MAIL_QUEUE, type SyncMailboxJob } from "@ai-panel/mail";
import { createRedis, checkEvictionPolicy } from "./redis";
import { startHeartbeat } from "./heartbeat";
import { syncMailbox } from "./sync/sync-mailbox";

/** Her kutu en geç bu aralıkla senkronlanır (hedef: mail 5 dk içinde panelde). */
const SYNC_EVERY_MS = 2 * 60 * 1000;
/** Bu kadar ardışık başarısızlıktan sonra kutu "hata" durumuna geçer. */
const ERROR_AFTER_FAILURES = 3;

/** Parola çözme gibi IMAP dışı hatalar; IMAP hata sınıflandırmasına girmemeli. */
class LocalError extends Error {}

async function main() {
  const connection = createRedis();
  await checkEvictionPolicy(connection);
  const db = createDb(undefined, { max: 10 });

  const queue = new Queue(MAIL_QUEUE, { connection });

  await queue.upsertJobScheduler("sync-all-mailboxes", { every: SYNC_EVERY_MS }, { name: JOB_SYNC_ALL, data: {} });

  /** Senkronlanacak kutular: aktif olanlar ve şifre dışı bir hatayla düşenler. */
  async function enqueueAll() {
    const rows = await db
      .select({ id: mailboxes.id })
      .from(mailboxes)
      .where(
        or(
          eq(mailboxes.status, "active"),
          and(eq(mailboxes.status, "error"), sql`${mailboxes.errorKind} IS DISTINCT FROM 'auth'`),
        ),
      );
    for (const { id } of rows) {
      // Aynı kutu için kuyrukta/çalışmakta bir iş varsa yenisi eklenmez (jobId tekil)
      await queue.add(JOB_SYNC_MAILBOX, { mailboxId: id, reason: "schedule" } satisfies SyncMailboxJob, {
        jobId: `mb-${id}`,
        attempts: 3,
        backoff: { type: "exponential", delay: 30_000 },
        removeOnComplete: true,
        removeOnFail: true,
      });
    }
    return rows.length;
  }

  async function runSync(job: Job<SyncMailboxJob>) {
    const { mailboxId } = job.data;
    const log = (m: string) => console.log(`[sync ${mailboxId.slice(0, 8)}] ${m}`);
    try {
      const stats = await syncMailbox(db, mailboxId, log).catch((err: unknown) => {
        if (err instanceof Error && /MAILBOX_ENCRYPTION_KEY|Şifreli değer|Unsupported state or unable to authenticate data/.test(err.message)) {
          throw new LocalError(`Kayıtlı parola çözülemedi (${err.message}). Şifreleme anahtarı değişmiş olabilir; kutunun parolasını yeniden girin.`);
        }
        throw err;
      });
      if (stats) {
        log(stats.map((s) => `${s.folder}: ${s.inserted} yeni / ${s.found} bulunan${s.remaining ? ` (+${s.remaining} sonraki turda)` : ""}`).join(", "));
      }
    } catch (err) {
      const { kind, error } = err instanceof LocalError ? { kind: "other" as const, error: err.message } : describeImapError(err);
      const [row] = await db
        .update(mailboxes)
        .set({ lastError: error, errorKind: kind, consecutiveFailures: sql`${mailboxes.consecutiveFailures} + 1` })
        .where(eq(mailboxes.id, mailboxId))
        .returning({ failures: mailboxes.consecutiveFailures });
      // Şifre hatası: hemen "hata" ve yeniden deneme yok (cPanel/sağlayıcı hesabı kilitlemesin)
      if (kind === "auth" || (row && row.failures >= ERROR_AFTER_FAILURES)) {
        await db.update(mailboxes).set({ status: "error" }).where(eq(mailboxes.id, mailboxId));
      }
      log(`hata (${kind}): ${error}`);
      if (kind === "auth" || err instanceof LocalError) return; // tekrar denemenin anlamı yok
      throw err;
    }
  }

  const worker = new Worker(
    MAIL_QUEUE,
    async (job) => {
      if (job.name === JOB_SYNC_ALL) {
        const n = await enqueueAll();
        if (n) console.log(`[sync] ${n} kutu kuyruğa alındı`);
        return;
      }
      if (job.name === JOB_SYNC_MAILBOX) return runSync(job as Job<SyncMailboxJob>);
    },
    { connection, concurrency: 4, lockDuration: 120_000 },
  );

  worker.on("failed", (job, err) =>
    console.error(`[sync] ${job?.name} ${job?.id} başarısız (deneme ${job?.attemptsMade}):`, err.message),
  );

  const stopHeartbeat = startHeartbeat(connection, db);

  console.log("[worker] hazır");

  const shutdown = async (signal: string) => {
    console.log(`[worker] ${signal} alındı, kapanıyor…`);
    stopHeartbeat();
    await worker.close();
    await queue.close();
    connection.disconnect();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("[worker] başlatılamadı:", err);
  process.exit(1);
});
