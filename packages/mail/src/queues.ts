/** Web ve worker'ın paylaştığı kuyruk/iş adları ve Redis anahtarları. */
export const MAIL_QUEUE = "mail-sync";
export const JOB_SYNC_ALL = "sync-all";
export const JOB_SYNC_MAILBOX = "sync-mailbox";
export type SyncMailboxJob = { mailboxId: string; reason: "schedule" | "manual" | "created" };

export const AI_QUEUE = "ai";
export const JOB_AI_SCAN = "ai-scan";
export const OPS_QUEUE = "ops";
export const JOB_NOTIFY_TICK = "notify-tick";
export const JOB_RETENTION = "retention";
/** Elle: bir firmanın sabah özetini hemen üret (Ayarlar → Bildirimler → "Şimdi gönder"). */
export const JOB_DIGEST_NOW = "digest-now";
export type DigestNowJob = { tenantId: string };

export const WORKER_STATUS_KEY = "worker:status";
export type WorkerStatus = {
  at: string;
  startedAt: string;
  aiProvider: string | null;
  smtp: boolean;
  lastAiRun?: { at: string; processed: number; llm: number; prefiltered: number; deferred: number; failed: number } | null;
};
