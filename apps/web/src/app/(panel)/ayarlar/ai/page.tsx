import { and, eq, inArray, messages, sql } from "@ai-panel/db";
import { Notice, PageHeader, Section, Stat } from "@/components/page-header";
import { db } from "@/lib/db";
import { usd } from "@/lib/format";
import { requirePermission, requireTenant } from "@/lib/session";
import { getTenant } from "@/lib/tenant";
import { workerStatus } from "@/lib/worker-status";

export const metadata = { title: "AI kullanımı · Ayarlar" };

export default async function AiUsagePage() {
  await requirePermission("settings.manage");
  const user = await requireTenant();
  const t = user.tenantId;
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

  const [tenant, status, [u], [d], [p]] = await Promise.all([
    getTenant(t),
    workerStatus(),
    db().execute<{ llm: number; pre: number; failed: number; tin: number; tout: number; cost: string }>(sql`
      SELECT count(*) FILTER (WHERE source = 'llm')::int AS llm,
        count(*) FILTER (WHERE source = 'prefilter')::int AS pre,
        count(*) FILTER (WHERE source = 'llm' AND confidence = 0)::int AS failed,
        coalesce(sum(input_tokens), 0)::int AS tin, coalesce(sum(output_tokens), 0)::int AS tout,
        coalesce(sum(cost_usd), 0)::text AS cost
      FROM ai_results WHERE tenant_id = ${t} AND created_at >= ${monthStart}::timestamptz`),
    db().execute<{ n: number; cost: string }>(sql`
      SELECT count(*)::int AS n, coalesce(sum(cost_usd), 0)::text AS cost FROM daily_summaries WHERE tenant_id = ${t} AND created_at >= ${monthStart}::timestamptz`),
    db()
      .select({ pending: sql<number>`count(*) filter (where ${messages.aiStatus} = 'pending')::int`, deferred: sql<number>`count(*) filter (where ${messages.aiStatus} = 'deferred')::int` })
      .from(messages)
      .where(and(eq(messages.tenantId, t), inArray(messages.aiStatus, ["pending", "deferred"]))),
  ]);
  const spent = Number(u?.cost ?? 0) + Number(d?.cost ?? 0);
  const limit = tenant.monthlyAiBudgetUsd != null ? Number(tenant.monthlyAiBudgetUsd) : null;
  const total = (u?.llm ?? 0) + (u?.pre ?? 0);

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="AI kullanımı" back={{ href: "/ayarlar", label: "Ayarlar" }} description="Bu ay (UTC takvim ayı)" />
      {status && !status.aiProvider && <Notice tone="warning">Sunucuda AI anahtarı tanımlı değil; sadece ön filtre çalışıyor. Mailler anahtar eklenince işlenecek.</Notice>}
      {limit != null && spent >= limit && <Notice tone="danger">Aylık AI limiti doldu. Yeni mailler limit artırılana ya da yeni ay başlayana kadar beklemede kalır.</Notice>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="İşlenen mail" value={total.toLocaleString("tr-TR")} />
        <Stat label="Ön filtreyle ayıklanan" value={total ? `%${Math.round(((u?.pre ?? 0) / total) * 100)}` : "—"} />
        <Stat label="Harcama" value={usd(spent)} />
        <Stat label="Aylık limit" value={limit != null ? usd(limit) : "Limitsiz"} tone={limit != null && spent >= limit * 0.8 ? "warning" : "default"} />
      </div>
      {limit != null && (
        <div className="h-2 overflow-hidden rounded-full bg-[var(--chart-bar-muted)]" role="img" aria-label={`Limitin %${Math.round((spent / limit) * 100)}'i kullanıldı`}>
          <div className="h-full rounded-full bg-[var(--chart-bar)]" style={{ width: `${Math.min(100, (spent / limit) * 100)}%` }} />
        </div>
      )}

      <Section title="Ayrıntı">
        <table className="w-full rounded-lg border text-sm">
          <tbody className="tabular-nums">
            {[
              ["AI ile sınıflandırılan", (u?.llm ?? 0).toLocaleString("tr-TR")],
              ["Sınıflandırılamayan (onay kuyruğuna düştü)", (u?.failed ?? 0).toLocaleString("tr-TR")],
              ["Giriş / çıkış token", `${(u?.tin ?? 0).toLocaleString("tr-TR")} / ${(u?.tout ?? 0).toLocaleString("tr-TR")}`],
              ["Günlük özet sayısı", String(d?.n ?? 0)],
              ["Sırada bekleyen mail", String(p?.pending ?? 0)],
              ["Ertelenen (anahtar/limit)", String(p?.deferred ?? 0)],
            ].map(([k, v]) => (
              <tr key={k} className="border-b last:border-0">
                <td className="px-4 py-2 text-muted-foreground">{k}</td>
                <td className="px-4 py-2 text-right">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <p className="text-xs text-muted-foreground">Limit, aboneliğinize göre bizim tarafımızdan ayarlanır. Değişiklik için destekle iletişime geçin.</p>
    </div>
  );
}
