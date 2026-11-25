import { asc, mailboxes, messages, sql, tenants } from "@ai-panel/db";
import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { dateTime, relativeTime } from "@/lib/format";
import { requirePermission } from "@/lib/session";

export const metadata = { title: "Posta kutuları · Yönetim" };

export default async function AdminMailboxesPage() {
  await requirePermission("admin.access");
  const [tenantRows, boxes, msgCounts] = await Promise.all([
    db().select({ id: tenants.id, name: tenants.name }).from(tenants),
    db()
      .select({
        id: mailboxes.id,
        tenantId: mailboxes.tenantId,
        email: mailboxes.email,
        host: mailboxes.imapHost,
        status: mailboxes.status,
        errorKind: mailboxes.errorKind,
        lastError: mailboxes.lastError,
        lastSyncedAt: mailboxes.lastSyncedAt,
        failures: mailboxes.consecutiveFailures,
      })
      .from(mailboxes)
      .orderBy(asc(mailboxes.email)),
    db()
      .select({
        id: messages.mailboxId,
        n: sql<number>`count(*)::int`,
        last24: sql<number>`count(*) filter (where ${messages.createdAt} >= now() - interval '24 hours')::int`,
      })
      .from(messages)
      .groupBy(messages.mailboxId),
  ]);
  const tenantName = new Map(tenantRows.map((t) => [t.id, t.name]));
  const now = new Date();
  const stale = (d: Date | null) => !d || now.getTime() - d.getTime() > 10 * 60_000;

  return (
    <div className="max-w-6xl space-y-4">
      <AutoRefresh seconds={30} />
      <PageHeader title="Posta kutuları" description="Tüm firmaların kutuları; 10 dakikadan uzun süredir senkronlanmayan aktif kutu 'gecikmede' görünür." />
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-4 py-2 font-normal">Kutu</th>
              <th className="font-normal">Firma</th>
              <th className="font-normal">Sunucu</th>
              <th className="font-normal">Mail (24 s)</th>
              <th className="font-normal">Son senkron</th>
              <th className="pr-4 font-normal">Durum</th>
            </tr>
          </thead>
          <tbody>
            {boxes.map((b) => {
              const mc = msgCounts.find((m) => m.id === b.id);
              return (
                <tr key={b.id} className="border-b align-top last:border-0">
                  <td className="px-4 py-2 font-medium">{b.email}</td>
                  <td>{tenantName.get(b.tenantId)}</td>
                  <td className="text-xs text-muted-foreground">{b.host}</td>
                  <td className="tabular-nums">
                    {(mc?.n ?? 0).toLocaleString("tr-TR")} ({mc?.last24 ?? 0})
                  </td>
                  <td title={dateTime(b.lastSyncedAt)}>{relativeTime(b.lastSyncedAt, now)}</td>
                  <td className="space-y-1 py-2 pr-4">
                    {b.status === "paused" ? (
                      <Badge>Duraklatıldı</Badge>
                    ) : b.status === "error" ? (
                      <Badge tone="danger">{b.errorKind === "auth" ? "Şifre hatası" : "Hata"}</Badge>
                    ) : stale(b.lastSyncedAt) ? (
                      <Badge tone="warning">Gecikmede</Badge>
                    ) : (
                      <Badge tone="success">Çalışıyor</Badge>
                    )}
                    {b.lastError && (
                      <div className="max-w-xs text-xs text-red-700 dark:text-red-400">
                        {b.lastError} ({b.failures}×)
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {boxes.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-4 text-muted-foreground">
                  Henüz posta kutusu yok.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
