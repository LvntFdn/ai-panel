import { Queue, Worker } from "bullmq";
import { createDb } from "@ai-panel/db";
import { createRedis, checkEvictionPolicy } from "./redis";
import { startHeartbeat } from "./heartbeat";

const SYNC_QUEUE = "mail-sync";
/** Faz 2 hedefi: her kutu 2–3 dakikada bir senkronlanır. */
const SYNC_EVERY_MS = 3 * 60 * 1000;

async function main() {
  const connection = createRedis();
  await checkEvictionPolicy(connection);

  const syncQueue = new Queue(SYNC_QUEUE, { connection });

  // Tek bir zamanlayıcı tüm aktif kutuları kuyruğa atar (Faz 2'de doldurulacak)
  await syncQueue.upsertJobScheduler(
    "sync-all-mailboxes",
    { every: SYNC_EVERY_MS },
    { name: "sync-all", data: {} },
  );

  const worker = new Worker(
    SYNC_QUEUE,
    async (job) => {
      // Faz 2: aktif kutuları listele → her biri için IMAP senkronu (imapflow)
      console.log(`[sync] ${job.name} #${job.id} çalıştı (henüz iş yok)`);
    },
    { connection, concurrency: 4 },
  );

  worker.on("failed", (job, err) => console.error(`[sync] ${job?.id} başarısız:`, err.message));

  const db = createDb(undefined, { max: 5 });
  const stopHeartbeat = startHeartbeat(connection, db);

  console.log("[worker] hazır");

  const shutdown = async (signal: string) => {
    console.log(`[worker] ${signal} alındı, kapanıyor…`);
    stopHeartbeat();
    await worker.close();
    await syncQueue.close();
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
