import Link from "next/link";
import { sql } from "@ai-panel/db";
import { PageHeader } from "@/components/page-header";
import { db } from "@/lib/db";
import { usd } from "@/lib/format";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata = { title: "Kullanım ve maliyet · Yönetim" };

export default async function UsagePage({ searchParams }: { searchParams: Promise<{ ay?: string }> }) {
  await requirePermission("admin.access");
  const sp = await searchParams;
  const now = new Date();
  const m = /^\d{4}-\d{2}$/.test(sp.ay ?? "") ? sp.ay! : `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const [y, mo] = m.split("-").map(Number) as [number, number];
  const from = new Date(Date.UTC(y, mo - 1, 1));
  const to = new Date(Date.UTC(y, mo, 1));
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });

  const rows = await db().execute<{
    id: string;
    name: string;
    budget: string | null;
    mails: number;
    llm: number;
    pre: number;
    failed: number;
    tin: number;
    tout: number;
    cost: string;
    digest_cost: string;
    approved: number;
    corrected: number;
    rejected: number;
  }>(sql`
    SELECT t.id, t.name, t.monthly_ai_budget_usd::text AS budget,
      (SELECT count(*)::int FROM messages x WHERE x.tenant_id = t.id AND x.direction = 'inbound' AND x.created_at >= ${from.toISOString()}::timestamptz AND x.created_at < ${to.toISOString()}::timestamptz) AS mails,
      count(r.id) FILTER (WHERE r.source = 'llm')::int AS llm,
      count(r.id) FILTER (WHERE r.source = 'prefilter')::int AS pre,
      count(r.id) FILTER (WHERE r.source = 'llm' AND r.confidence = 0)::int AS failed,
      coalesce(sum(r.input_tokens), 0)::int AS tin, coalesce(sum(r.output_tokens), 0)::int AS tout,
      coalesce(sum(r.cost_usd), 0)::text AS cost,
      (SELECT coalesce(sum(d.cost_usd), 0)::text FROM daily_summaries d WHERE d.tenant_id = t.id AND d.created_at >= ${from.toISOString()}::timestamptz AND d.created_at < ${to.toISOString()}::timestamptz) AS digest_cost,
      (SELECT count(*)::int FROM review_items ri WHERE ri.tenant_id = t.id AND ri.status = 'approved' AND ri.reviewed_at >= ${from.toISOString()}::timestamptz AND ri.reviewed_at < ${to.toISOString()}::timestamptz) AS approved,
      (SELECT count(*)::int FROM review_items ri WHERE ri.tenant_id = t.id AND ri.status = 'corrected' AND ri.reviewed_at >= ${from.toISOString()}::timestamptz AND ri.reviewed_at < ${to.toISOString()}::timestamptz) AS corrected,
      (SELECT count(*)::int FROM review_items ri WHERE ri.tenant_id = t.id AND ri.status = 'rejected' AND ri.reviewed_at >= ${from.toISOString()}::timestamptz AND ri.reviewed_at < ${to.toISOString()}::timestamptz) AS rejected
    FROM tenants t
    LEFT JOIN ai_results r ON r.tenant_id = t.id AND r.created_at >= ${from.toISOString()}::timestamptz AND r.created_at < ${to.toISOString()}::timestamptz
    GROUP BY t.id ORDER BY t.name`);

  const total = rows.reduce((a, r) => a + Number(r.cost) + Number(r.digest_cost), 0);
  const pct = (a: number, b: number) => (b ? `%${Math.round((a / b) * 100)}` : "—");

  return (
    <div className="max-w-6xl space-y-4">
      <PageHeader title="Kullanım ve maliyet" description={`${m} · toplam ${usd(total)}`}>
        <div className="flex flex-wrap gap-1 text-sm">
          {months.map((x) => (
            <Link key={x} href={`/yonetim/kullanim?ay=${x}`} className={cn("rounded-md px-2.5 py-1.5", x === m ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
              {x}
            </Link>
          ))}
        </div>
      </PageHeader>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-4 py-2 font-normal">Firma</th>
              <th className="font-normal">Gelen mail</th>
              <th className="font-normal">AI / ön filtre</th>
              <th className="font-normal">Hatalı</th>
              <th className="font-normal">Token (giriş/çıkış)</th>
              <th className="font-normal">Maliyet</th>
              <th className="font-normal">Limit</th>
              <th className="pr-4 font-normal">Öneri: onay / düzeltme / red</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((r) => {
              const cost = Number(r.cost) + Number(r.digest_cost);
              const budget = r.budget != null ? Number(r.budget) : null;
              const reviewed = r.approved + r.corrected + r.rejected;
              return (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="px-4 py-2 font-medium">{r.name}</td>
                  <td>{r.mails.toLocaleString("tr-TR")}</td>
                  <td>
                    {r.llm} / {r.pre} <span className="text-xs text-muted-foreground">({pct(r.pre, r.llm + r.pre)} ayıklandı)</span>
                  </td>
                  <td>{r.failed}</td>
                  <td className="text-xs">
                    {r.tin.toLocaleString("tr-TR")} / {r.tout.toLocaleString("tr-TR")}
                  </td>
                  <td>
                    {usd(cost)}
                    {r.mails ? <span className="block text-xs text-muted-foreground">{usd(cost / r.mails)}/mail</span> : null}
                  </td>
                  <td className={cn(budget != null && cost >= budget && "font-medium text-red-600 dark:text-red-400")}>{budget != null ? `${usd(budget)} (${pct(cost, budget)})` : "—"}</td>
                  <td className="pr-4">
                    {reviewed ? `${pct(r.approved, reviewed)} / ${pct(r.corrected, reviewed)} / ${pct(r.rejected, reviewed)}` : "—"}
                    <span className="block text-xs text-muted-foreground">{reviewed} öneri</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Maliyet, Anthropic liste fiyatlarıyla hesaplanır (Haiku sınıflandırma + Sonnet günlük özet). Gerçek fatura için Anthropic Console'a bakın.</p>
    </div>
  );
}
