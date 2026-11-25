import type { Redis } from "ioredis";
import { WORKER_STATUS_KEY, type WorkerStatus } from "@ai-panel/mail";

/** Web'in "Sistem" ekranı için worker durumu (Redis'te, 5 dk ömürlü). */
export async function writeStatus(redis: Redis, s: WorkerStatus) {
  await redis.set(WORKER_STATUS_KEY, JSON.stringify(s), "EX", 300);
}
