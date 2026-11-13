import { asc, eq, mailboxes, messages, sql, tenants, users } from "@ai-panel/db";
import { AutoRefresh } from "@/components/auto-refresh";
import { SignOutButton } from "@/components/sign-out-button";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { dateTime, relativeTime } from "@/lib/format";
import { requirePermission } from "@/lib/session";

/** Yönetim paneli (süper admin). MVP: Firmalar, Posta kutuları, (Kullanım ve maliyet, Sistem: Faz 3+). */
export default async function AdminHome() {
  const user = await requirePermission("admin.access");

  const [tenantRows, userCounts, boxes, msgCounts] = await Promise.all([
    db().select().from(tenants).orderBy(asc(tenants.name)),
    db().select({ id: users.tenantId, n: sql<number>`count(*)::int` }).from(users).groupBy(users.tenantId),
    db()
      .select({
        id: mailboxes.id,
        tenantId: mailboxes.tenantId,
        email: mailboxes.email,
        status: mailboxes.status,
        errorKind: mailboxes.errorKind,
        lastError: mailboxes.lastError,
        lastSyncedAt: mailboxes.lastSyncedAt,
        failures: mailboxes.consecutiveFailures,
      })
      .from(mailboxes)
      .orderBy(asc(mailboxes.email)),
    db().select({ id: messages.mailboxId, n: sql<number>`count(*)::int` }).from(messages).groupBy(messages.mailboxId),
  ]);
  const tenantName = new Map(tenantRows.map((t) => [t.id, t.name]));
  const now = new Date();
  // 10 dakikadan uzun süredir senkronlanmayan aktif kutu = sorun
  const stale = (d: Date | null) => !d || now.getTime() - d.getTime() > 10 * 60_000;

  return (
    <div className="mx-auto max-w-5xl space-y-10 p-8">
      <AutoRefresh seconds={30} />
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Yönetim paneli</h1>
          <p className="mt-1 text-muted-foreground">Hoş geldiniz, {user.name}.</p>
        </div>
        <SignOutButton />
      </div>

      <section>
        <h2 className="text-lg font-medium">Firmalar</h2>
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="py-2">Firma</th><th>Kısa ad</th><th>Paket</th><th>Kullanıcı</th><th>Kutu</th><th>Pilot bitişi</th><th>Durum</th>
            </tr>
          </thead>
          <tbody>
            {tenantRows.map((t) => (
              <tr key={t.id} className="border-b last:border-0">
                <td className="py-2 font-medium">{t.name}</td>
                <td>{t.slug}</td>
                <td>{t.plan}</td>
                <td>{userCounts.find((u) => u.id === t.id)?.n ?? 0}</td>
                <td>{boxes.filter((b) => b.tenantId === t.id).length}</td>
                <td>{t.pilotEndsAt ? dateTime(t.pilotEndsAt) : "—"}</td>
                <td>{t.isActive ? <Badge tone="success">Aktif</Badge> : <Badge>Pasif</Badge>}</td>
              </tr>
            ))}
            {tenantRows.length === 0 && (
              <tr><td colSpan={7} className="py-4 text-muted-foreground">Henüz firma yok.</td></tr>
            )}
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="text-lg font-medium">Posta kutuları</h2>
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="py-2">Kutu</th><th>Firma</th><th>Mail</th><th>Son senkron</th><th>Durum</th>
            </tr>
          </thead>
          <tbody>
            {boxes.map((b) => (
              <tr key={b.id} className="border-b align-top last:border-0">
                <td className="py-2 font-medium">{b.email}</td>
                <td>{tenantName.get(b.tenantId)}</td>
                <td>{(msgCounts.find((m) => m.id === b.id)?.n ?? 0).toLocaleString("tr-TR")}</td>
                <td title={dateTime(b.lastSyncedAt)}>{relativeTime(b.lastSyncedAt, now)}</td>
                <td className="space-y-1 py-2">
                  {b.status === "paused" ? (
                    <Badge>Duraklatıldı</Badge>
                  ) : b.status === "error" ? (
                    <Badge tone="danger">{b.errorKind === "auth" ? "Şifre hatası" : "Hata"}</Badge>
                  ) : stale(b.lastSyncedAt) ? (
                    <Badge tone="warning">Gecikmede</Badge>
                  ) : (
                    <Badge tone="success">Çalışıyor</Badge>
                  )}
                  {b.lastError && <div className="max-w-xs text-xs text-red-700 dark:text-red-400">{b.lastError} ({b.failures}×)</div>}
                </td>
              </tr>
            ))}
            {boxes.length === 0 && (
              <tr><td colSpan={5} className="py-4 text-muted-foreground">Henüz posta kutusu yok.</td></tr>
            )}
          </tbody>
        </table>
      </section>

      <p className="text-xs text-muted-foreground">Kullanım ve maliyet ile sistem ekranları AI işleme (Faz 3) ile birlikte gelecek.</p>
    </div>
  );
}
