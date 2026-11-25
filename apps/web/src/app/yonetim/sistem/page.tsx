import { desc, eq, notificationLog, sql, tenants } from "@ai-panel/db";
import { AutoRefresh } from "@/components/auto-refresh";
import { Notice, PageHeader, Section } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { dateTime, relativeTime } from "@/lib/format";
import { queueCounts } from "@/lib/ops-queue";
import { requirePermission } from "@/lib/session";
import { workerStatus } from "@/lib/worker-status";

export const metadata = { title: "Sistem · Yönetim" };

export default async function SystemPage() {
  await requirePermission("admin.access");
  const [status, queues, [dbInfo], notes, migrations] = await Promise.all([
    workerStatus(),
    queueCounts(),
    db().execute<{ size: string; version: string }>(sql`SELECT pg_size_pretty(pg_database_size(current_database())) AS size, current_setting('server_version') AS version`),
    db()
      .select({ n: notificationLog, tenant: tenants.name })
      .from(notificationLog)
      .leftJoin(tenants, eq(tenants.id, notificationLog.tenantId))
      .orderBy(desc(notificationLog.createdAt))
      .limit(30),
    db()
      .execute<{ hash: string; created_at: string }>(sql`SELECT hash, created_at::text FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1`)
      .catch(() => [] as { hash: string; created_at: string }[]),
  ]);

  const env = [
    ["Web: BETTER_AUTH_URL", process.env.BETTER_AUTH_URL ?? "—"],
    ["Web: MAILBOX_ENCRYPTION_KEY", process.env.MAILBOX_ENCRYPTION_KEY ? "tanımlı" : "YOK"],
    ["Worker: AI sağlayıcı", status ? (status.aiProvider ?? "YOK (ANTHROPIC_API_KEY)") : "worker yanıt vermiyor"],
    ["Worker: SMTP", status ? (status.smtp ? "tanımlı" : "YOK (SMTP_HOST...)") : "worker yanıt vermiyor"],
    ["PostgreSQL", dbInfo ? `${dbInfo.version} · ${dbInfo.size}` : "—"],
    ["Son migration", migrations[0] ? new Date(Number(migrations[0].created_at)).toISOString().slice(0, 10) : "—"],
  ];

  return (
    <div className="max-w-5xl space-y-6">
      <AutoRefresh seconds={30} />
      <PageHeader title="Sistem" />
      {!status && <Notice tone="danger">Worker son 5 dakikada durum yazmadı.</Notice>}

      <Section title="Bileşenler">
        <table className="w-full rounded-lg border text-sm">
          <tbody>
            {env.map(([k, v]) => (
              <tr key={k} className="border-b last:border-0">
                <td className="px-4 py-2 text-muted-foreground">{k}</td>
                <td className="px-4 py-2">{v}</td>
              </tr>
            ))}
            {status && (
              <tr>
                <td className="px-4 py-2 text-muted-foreground">Worker</td>
                <td className="px-4 py-2">
                  {relativeTime(new Date(status.startedAt))} başladı · nabız {relativeTime(new Date(status.at))}
                  {status.lastAiRun && ` · son AI turu ${relativeTime(new Date(status.lastAiRun.at))}: ${status.lastAiRun.processed} mail (${status.lastAiRun.llm} AI, ${status.lastAiRun.prefiltered} ön filtre, ${status.lastAiRun.failed} hatalı)`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Section>

      <Section title="Kuyruklar">
        {queues ? (
          <table className="w-full rounded-lg border text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-4 py-2 font-normal">Kuyruk</th>
                <th className="font-normal">Bekleyen</th>
                <th className="font-normal">Çalışan</th>
                <th className="font-normal">Zamanlanmış</th>
                <th className="pr-4 font-normal">Başarısız</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {queues.map((q) => (
                <tr key={q.name} className="border-b last:border-0">
                  <td className="px-4 py-2 font-mono text-xs">{q.name}</td>
                  <td>{q.waiting}</td>
                  <td>{q.active}</td>
                  <td>{q.delayed}</td>
                  <td className="pr-4">{q.failed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Notice tone="danger">Redis'e ulaşılamadı.</Notice>
        )}
      </Section>

      <Section title="Son bildirimler">
        {notes.length ? (
          <ul className="divide-y rounded-lg border text-sm">
            {notes.map(({ n, tenant }) => (
              <li key={n.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
                <Badge tone={n.status === "sent" ? "success" : n.status === "failed" ? "danger" : "neutral"}>{n.status === "sent" ? "Gönderildi" : n.status === "failed" ? "Hata" : "Atlandı"}</Badge>
                <span>{n.kind}</span>
                <span className="text-muted-foreground">{tenant}</span>
                <span className="text-xs text-muted-foreground">{n.recipients.length} alıcı</span>
                {n.error && <span className="text-xs text-muted-foreground">· {n.error}</span>}
                <span className="ml-auto text-xs text-muted-foreground">{dateTime(n.createdAt)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">Henüz bildirim yok.</p>
        )}
      </Section>
      <p className="text-xs text-muted-foreground">Ayrıntılı loglar: Coolify → ai-panel-worker / ai-panel-web → Logs. Kesinti izleme: https://durum.akilliofis.tr</p>
    </div>
  );
}
