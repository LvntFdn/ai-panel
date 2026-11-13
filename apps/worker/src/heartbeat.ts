import type { Redis } from "ioredis";
import { sql, type Db } from "@ai-panel/db";

const EVERY_MS = 60_000;

/**
 * Uptime Kuma "Push" monitörü için nabız. Her dakika Redis ve Postgres'i
 * yoklar, sonucu UPTIME_KUMA_PUSH_URL'ye bildirir. Worker çökerse nabız
 * kesilir ve Kuma alarm verir. URL tanımlı değilse hiçbir şey yapmaz.
 */
export function startHeartbeat(redis: Redis, db: Db): () => void {
  const pushUrl = process.env.UPTIME_KUMA_PUSH_URL;
  if (!pushUrl) {
    console.log("[heartbeat] UPTIME_KUMA_PUSH_URL yok, nabız kapalı");
    return () => {};
  }

  const beat = async () => {
    const started = Date.now();
    let status = "up";
    let msg = "OK";
    try {
      await redis.ping();
      await db.execute(sql`select 1`);
    } catch (err) {
      status = "down";
      msg = `hata: ${(err as Error).message}`.slice(0, 200);
    }
    const url = new URL(pushUrl);
    url.searchParams.set("status", status);
    url.searchParams.set("msg", msg);
    url.searchParams.set("ping", String(Date.now() - started));
    try {
      await fetch(url, { signal: AbortSignal.timeout(10_000) });
    } catch (err) {
      console.warn("[heartbeat] gönderilemedi:", (err as Error).message);
    }
  };

  void beat();
  const timer = setInterval(() => void beat(), EVERY_MS);
  return () => clearInterval(timer);
}
