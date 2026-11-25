import { Queue, Worker, type Job } from "bullmq";
import { createProvider } from "@ai-panel/ai";
import { and, createDb, eq, mailboxes, or, sql, tenants } from "@ai-panel/db";
import {
  AI_QUEUE,
  describeImapError,
  JOB_AI_SCAN,
  JOB_DIGEST_NOW,
  JOB_NOTIFY_TICK,
  JOB_RETENTION,
  JOB_SYNC_ALL,
  JOB_SYNC_MAILBOX,
  MAIL_QUEUE,
  OPS_QUEUE,
  type DigestNowJob,
  type SyncMailboxJob,
  type WorkerStatus,
} from "@ai-panel/mail";
import { createRedis, checkEvictionPolicy } from "./redis";
import { startHeartbeat } from "./heartbeat";
import { syncMailbox } from "./sync/sync-mailbox";
import { processPending } from "./ai/process";
import { createMailer } from "./notify/mailer";
import { runDigests, sendUnansweredAlerts, sendUrgentAlert } from "./notify/notify";
import { runRetention } from "./maintenance/retention";
import { writeStatus } from "./status";

/** Her kutu en geç bu aralıkla senkronlanır (hedef: mail 5 dk içinde panelde). */
const SYNC_EVERY_MS = 2 * 60 * 1000;
/** Bekleyen mailler en geç bu aralıkla AI'dan geçer (yeni mail gelince hemen tetiklenir). */
const AI_SCAN_EVERY_MS = 60 * 1000;
/** Sabah özeti / yanıtsız uyarı kontrolü. */
const NOTIFY_EVERY_MS = 5 * 60 * 1000;
/** Bu kadar ardışık başarısızlıktan sonra kutu "hata" durumuna geçer. */
const ERROR_AFTER_FAILURES = 3;

/** Parola çözme gibi IMAP dışı hatalar; IMAP hata sınıflandırmasına girmemeli. */
class LocalError extends Error {}

async function main() {
  const connection = createRedis();
  await checkEvictionPolicy(connection);
  const db = createDb(undefined, { max: 10 });

  const queue = new Queue(MAIL_QUEUE, { connection });
  const aiQueue = new Queue(AI_QUEUE, { connection });
  const opsQueue = new Queue(OPS_QUEUE, { connection });

  const provider = createProvider();
  const mailer = createMailer();
  console.log(`[ai] sağlayıcı: ${provider?.name ?? "yok (ANTHROPIC_API_KEY tanımlı değil; sadece ön filtre çalışır)"}`);
  console.log(`[notify] SMTP: ${mailer ? "tanımlı" : "tanımlı değil (bildirimler atlanır)"}`);
  if (mailer) mailer.verify().then(() => console.log("[notify] SMTP bağlantısı ✓"), (e: Error) => console.warn(`[notify] SMTP doğrulanamadı: ${e.message}`));

  await queue.upsertJobScheduler("sync-all-mailboxes", { every: SYNC_EVERY_MS }, { name: JOB_SYNC_ALL, data: {} });
  await aiQueue.upsertJobScheduler("ai-scan", { every: AI_SCAN_EVERY_MS }, { name: JOB_AI_SCAN, data: {} });
  await opsQueue.upsertJobScheduler("notify-tick", { every: NOTIFY_EVERY_MS }, { name: JOB_NOTIFY_TICK, data: {} });
  // Her gece 04:15 (TR) — saklama süresi dolan gövdeler
  await opsQueue.upsertJobScheduler("retention", { pattern: "15 1 * * *", tz: "UTC" }, { name: JOB_RETENTION, data: {} });

  const triggerAi = () =>
    aiQueue.add(JOB_AI_SCAN, {}, { jobId: "ai-scan-trigger", removeOnComplete: true, removeOnFail: true }).catch(() => {});

  /** Senkronlanacak kutular: aktif olanlar ve şifre dışı bir hatayla düşenler. */
  async function enqueueAll() {
    const rows = await db
      .select({ id: mailboxes.id })
      .from(mailboxes)
      .innerJoin(tenants, eq(tenants.id, mailboxes.tenantId))
      .where(
        and(
          eq(tenants.isActive, true),
          or(eq(mailboxes.status, "active"), and(eq(mailboxes.status, "error"), sql`${mailboxes.errorKind} IS DISTINCT FROM 'auth'`)),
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
      if (stats?.some((s) => s.inserted > 0)) await triggerAi();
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

  const startedAt = new Date().toISOString();
  let lastAiRun: WorkerStatus["lastAiRun"] = null;
  const status = () => writeStatus(connection, { at: new Date().toISOString(), startedAt, aiProvider: provider?.name ?? null, smtp: !!mailer, lastAiRun }).catch(() => {});
  void status();
  const statusTimer = setInterval(() => void status(), 60_000);

  const notifyDeps = { db, mailer, provider, log: (m: string) => console.log(m) };

  const aiWorker = new Worker(
    AI_QUEUE,
    async () => {
      // Birikmiş iş varsa birkaç parti üst üste; uzun ilk yüklemelerde de 2 dakikada bir sonraki tetiklenir
      for (let i = 0; i < 10; i++) {
        const r = await processPending({ db, provider, log: (m) => console.log(m), onUrgent: (info) => sendUrgentAlert(notifyDeps, info) });
        if (r.processed) {
          lastAiRun = { at: new Date().toISOString(), ...r };
          console.log(`[ai] ${r.processed} mail: ${r.llm} AI, ${r.prefiltered} ön filtre, ${r.skipped} giden, ${r.deferred} ertelendi, ${r.failed} hatalı`);
        }
        if (r.processed < 60 || r.deferred === r.processed) break;
      }
    },
    { connection, concurrency: 1, lockDuration: 10 * 60_000 },
  );
  aiWorker.on("failed", (job, err) => console.error(`[ai] ${job?.name} başarısız:`, err.message));

  const opsWorker = new Worker(
    OPS_QUEUE,
    async (job) => {
      if (job.name === JOB_NOTIFY_TICK) {
        await runDigests(notifyDeps);
        await sendUnansweredAlerts(notifyDeps);
      } else if (job.name === JOB_DIGEST_NOW) {
        await runDigests(notifyDeps, new Date(), { force: true, tenantId: (job.data as DigestNowJob).tenantId });
      } else if (job.name === JOB_RETENTION) {
        await runRetention(db, (m) => console.log(m));
      }
    },
    { connection, concurrency: 1, lockDuration: 10 * 60_000 },
  );
  opsWorker.on("failed", (job, err) => console.error(`[ops] ${job?.name} başarısız:`, err.message));

  const stopHeartbeat = startHeartbeat(connection, db);

  console.log("[worker] hazır");

  const shutdown = async (signal: string) => {
    console.log(`[worker] ${signal} alındı, kapanıyor…`);
    stopHeartbeat();
    clearInterval(statusTimer);
    await Promise.all([worker.close(), aiWorker.close(), opsWorker.close()]);
    await Promise.all([queue.close(), aiQueue.close(), opsQueue.close()]);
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
