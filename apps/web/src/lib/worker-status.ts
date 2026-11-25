import "server-only";
import { Redis } from "ioredis";
import { WORKER_STATUS_KEY, type WorkerStatus } from "@ai-panel/mail";

const g = globalThis as unknown as { __statusRedis?: Redis };

function redis(): Redis | null {
  const url = process.env.REDIS_URL;
  if (!url) return null;
  g.__statusRedis ??= new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: true, connectTimeout: 3000 });
  return g.__statusRedis;
}

/** Worker'ın son yazdığı durum (5 dk'dan eskiyse null: worker çalışmıyor olabilir). */
export async function workerStatus(): Promise<WorkerStatus | null> {
  try {
    const raw = await redis()?.get(WORKER_STATUS_KEY);
    return raw ? (JSON.parse(raw) as WorkerStatus) : null;
  } catch {
    return null;
  }
}
