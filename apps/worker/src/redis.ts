import { Redis } from "ioredis";

export function createRedis(url = process.env.REDIS_URL) {
  if (!url) throw new Error("REDIS_URL tanımlı değil");
  // BullMQ worker bağlantıları için zorunlu
  return new Redis(url, { maxRetriesPerRequest: null });
}

/** BullMQ, Redis bellek dolunca anahtar silmezse güvenlidir. */
export async function checkEvictionPolicy(redis: Redis) {
  try {
    const res = (await redis.config("GET", "maxmemory-policy")) as string[];
    const policy = res[1];
    if (policy !== "noeviction") {
      console.warn(`[redis] maxmemory-policy="${policy}". BullMQ için "noeviction" olmalı; kuyruk işleri kaybolabilir.`);
    } else {
      console.log('[redis] maxmemory-policy="noeviction" ✓');
    }
  } catch (err) {
    console.warn("[redis] maxmemory-policy okunamadı:", (err as Error).message);
  }
}
