import Link from "next/link";
import { sql } from "@ai-panel/db";
import { AutoRefresh } from "@/components/auto-refresh";
import { Notice, PageHeader, Stat } from "@/components/page-header";
import { db } from "@/lib/db";
import { relativeTime, usd } from "@/lib/format";
import { requirePermission } from "@/lib/session";
import { workerStatus } from "@/lib/worker-status";

export const metadata = { title: "Genel durum · Yönetim" };

export default async function AdminStatusPage() {
  const user = await requirePermission("admin.access");
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  const [[c], status] = await Promise.all([
    db().execute<{
      tenants: number;
      active_tenants: number;
      users: number;
      boxes: number;
      box_errors: number;
      box_stale: number;
      mails_24h: number;
      ai_pending: number;
      ai_deferred: number;
      reviews: number;
      cost: string;
      notify_failed: number;
    }>(sql`
      SELECT
        (SELECT count(*)::int FROM tenants) AS tenants,
        (SELECT count(*)::int FROM tenants WHERE is_active) AS active_tenants,
        (SELECT count(*)::int FROM users WHERE tenant_id IS NOT NULL AND is_active) AS users,
        (SELECT count(*)::int FROM mailboxes) AS boxes,
        (SELECT count(*)::int FROM mailboxes WHERE status = 'error') AS box_errors,
        (SELECT count(*)::int FROM mailboxes WHERE status = 'active' AND (last_synced_at IS NULL OR last_synced_at < now() - interval '10 minutes')) AS box_stale,
        (SELECT count(*)::int FROM messages WHERE created_at >= now() - interval '24 hours') AS mails_24h,
        (SELECT count(*)::int FROM messages WHERE ai_status = 'pending') AS ai_pending,
        (SELECT count(*)::int FROM messages WHERE ai_status = 'deferred') AS ai_deferred,
        (SELECT count(*)::int FROM review_items WHERE status = 'pending') AS reviews,
        ((SELECT coalesce(sum(cost_usd), 0) FROM ai_results WHERE created_at >= ${monthStart}::timestamptz) +
         (SELECT coalesce(sum(cost_usd), 0) FROM daily_summaries WHERE created_at >= ${monthStart}::timestamptz))::text AS cost,
        (SELECT count(*)::int FROM notification_log WHERE status = 'failed' AND created_at >= now() - interval '7 days') AS notify_failed`),
    workerStatus(),
  ]);

  return (
    <div className="max-w-5xl space-y-6">
      <AutoRefresh seconds={30} />
      <PageHeader title="Genel durum" description={`Hoş geldiniz, ${user.name}.`} />
      {!status && <Notice tone="danger">Worker son 5 dakikada durum bildirmedi: senkron, AI ve bildirimler durmuş olabilir. Coolify loglarına bakın.</Notice>}
      {status && !status.aiProvider && <Notice tone="warning">AI sağlayıcısı yok: worker'da ANTHROPIC_API_KEY tanımlı değil. {c?.ai_deferred ?? 0} mail bekliyor.</Notice>}
      {status && !status.smtp && <Notice tone="warning">SMTP tanımlı değil: sabah özeti ve uyarı mailleri gönderilmiyor (Bugün ekranı çalışır).</Notice>}
      {!!c?.box_errors && (
        <Notice tone="danger">
          {c.box_errors} posta kutusu hata durumunda.{" "}
          <Link href="/yonetim/kutular" className="underline">
            Kutulara bak
          </Link>
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Aktif firma" value={`${c?.active_tenants ?? 0}/${c?.tenants ?? 0}`} href="/yonetim/firmalar" />
        <Stat label="Aktif kullanıcı" value={c?.users ?? 0} />
        <Stat label="Posta kutusu" value={c?.boxes ?? 0} href="/yonetim/kutular" />
        <Stat label="Gecikmedeki kutu" value={c?.box_stale ?? 0} tone={c?.box_stale ? "warning" : "default"} href="/yonetim/kutular" />
        <Stat label="Son 24 saatte mail" value={(c?.mails_24h ?? 0).toLocaleString("tr-TR")} />
        <Stat label="AI sırası" value={`${c?.ai_pending ?? 0} + ${c?.ai_deferred ?? 0} ertelenen`} />
        <Stat label="Bu ay AI maliyeti" value={usd(Number(c?.cost ?? 0))} href="/yonetim/kullanim" />
        <Stat label="Başarısız bildirim (7 gün)" value={c?.notify_failed ?? 0} tone={c?.notify_failed ? "warning" : "default"} href="/yonetim/sistem" />
      </div>
      {status && (
        <p className="text-xs text-muted-foreground">
          Worker {relativeTime(new Date(status.startedAt))} başladı · son nabız {relativeTime(new Date(status.at))} · AI: {status.aiProvider ?? "yok"} · SMTP: {status.smtp ? "var" : "yok"}
          {status.lastAiRun ? ` · son AI turu ${relativeTime(new Date(status.lastAiRun.at))} (${status.lastAiRun.processed} mail)` : ""}
        </p>
      )}
    </div>
  );
}
