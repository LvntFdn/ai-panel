import { auditLog, notificationLog, resolveTenantSettings, sessions, sql, tenants, verifications, type Db } from "@ai-panel/db";

/**
 * Saklama süresi (varsayılan 12 ay) dolan mesajların gövdesini ve AI
 * özetini siler; zarf bilgisi (kimden, konu, tarih) istatistik için kalır.
 * Ayrıca süresi geçmiş oturum/doğrulama kayıtlarını ve eski bildirim
 * kayıtlarını temizler.
 */
export async function runRetention(db: Db, log: (m: string) => void, now = new Date()) {
  const ts = await db.select({ id: tenants.id, slug: tenants.slug, settings: tenants.settings }).from(tenants);
  for (const t of ts) {
    const months = resolveTenantSettings(t.settings).retentionMonths;
    const cutoff = new Date(now);
    cutoff.setMonth(cutoff.getMonth() - months);
    const purged = await db.execute<{ id: string }>(sql`
      UPDATE messages SET text_body = NULL, snippet = NULL, body_purged_at = now()
      WHERE tenant_id = ${t.id} AND sent_at < ${cutoff.toISOString()}::timestamptz AND body_purged_at IS NULL
      RETURNING id`);
    const n = purged.length;
    if (n) {
      await db.execute(sql`
        UPDATE ai_results SET summary = NULL, extracted = '{}'::jsonb
        WHERE tenant_id = ${t.id} AND message_id IN (SELECT id FROM messages WHERE tenant_id = ${t.id} AND body_purged_at IS NOT NULL) AND (summary IS NOT NULL OR extracted <> '{}'::jsonb)`);
      await db.execute(sql`
        UPDATE threads SET ai_summary = NULL
        WHERE tenant_id = ${t.id} AND last_message_at < ${cutoff.toISOString()}::timestamptz AND ai_summary IS NOT NULL`);
      await db.insert(auditLog).values({ tenantId: t.id, action: "retention.purge_bodies", entityType: "message", data: { count: n, months, before: cutoff.toISOString() } });
      log(`[retention] ${t.slug}: ${n} mail gövdesi silindi (${months} ay)`);
    }
  }
  await db.delete(sessions).where(sql`${sessions.expiresAt} < now()`);
  await db.delete(verifications).where(sql`${verifications.expiresAt} < now()`);
  await db.delete(notificationLog).where(sql`${notificationLog.createdAt} < now() - interval '180 days'`);

}
