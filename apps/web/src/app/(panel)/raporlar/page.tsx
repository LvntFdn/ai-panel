import Link from "next/link";
import { QUIET_CATEGORIES } from "@ai-panel/ai/categories";
import { and, eq, sql, users } from "@ai-panel/db";
import { countUnanswered } from "@ai-panel/db/insights";
import { Empty, PageHeader, Section, Stat } from "@/components/page-header";
import { db } from "@/lib/db";
import { amount, duration } from "@/lib/format";
import { requirePermission, requireTenant } from "@/lib/session";
import { getSettings, labeler } from "@/lib/tenant";
import { cn } from "@/lib/utils";

export const metadata = { title: "Raporlar · AI Operasyon Paneli" };

const PERIODS = [7, 30, 90] as const;
const dayf = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" });

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ donem?: string }> }) {
  await requirePermission("reports.view");
  const user = await requireTenant();
  const sp = await searchParams;
  const days = PERIODS.find((p) => String(p) === sp.donem) ?? 30;
  const t = user.tenantId;
  const since = new Date(Date.now() - days * 86_400_000);
  const sinceIso = since.toISOString();
  const [s, label] = await Promise.all([getSettings(t), labeler(t)]);
  const quiet = sql.join(
    QUIET_CATEGORIES.map((c) => sql`${c}`),
    sql`, `,
  );

  const [response, volume, cats, funnel, load, quality, unanswered] = await Promise.all([
    // İlk yanıt süresi: konuşmadaki ilk müşteri mailinden sonraki ilk giden maile kadar
    db().execute<{ total: number; answered: number; median: number | null; avg: number | null; within: number }>(sql`
      WITH f AS (
        SELECT t.id, min(m.sent_at) AS first_in
        FROM threads t JOIN messages m ON m.thread_id = t.id AND m.direction = 'inbound'
        WHERE t.tenant_id = ${t} AND (t.ai_category IS NULL OR t.ai_category NOT IN (${quiet}))
        GROUP BY t.id
      ), r AS (
        SELECT f.first_in,
          (SELECT min(o.sent_at) FROM messages o WHERE o.thread_id = f.id AND o.direction = 'outbound' AND o.sent_at > f.first_in) AS first_out
        FROM f WHERE f.first_in >= ${sinceIso}::timestamptz
      )
      SELECT count(*)::int AS total,
        count(first_out)::int AS answered,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_out - first_in) / 60) FILTER (WHERE first_out IS NOT NULL) AS median,
        avg(extract(epoch FROM first_out - first_in) / 60) FILTER (WHERE first_out IS NOT NULL) AS avg,
        count(*) FILTER (WHERE first_out - first_in <= ${`${s.replyThresholdHours} hours`}::interval)::int AS within
      FROM r`),
    db().execute<{ day: string; inbound: number; outbound: number }>(sql`
      SELECT to_char(date_trunc('day', sent_at AT TIME ZONE 'Europe/Istanbul'), 'YYYY-MM-DD') AS day,
        count(*) FILTER (WHERE direction = 'inbound')::int AS inbound,
        count(*) FILTER (WHERE direction = 'outbound')::int AS outbound
      FROM messages WHERE tenant_id = ${t} AND sent_at >= ${sinceIso}::timestamptz
      GROUP BY 1 ORDER BY 1`),
    db().execute<{ category: string; n: number }>(sql`
      SELECT r.category, count(*)::int AS n FROM ai_results r JOIN messages m ON m.id = r.message_id
      WHERE r.tenant_id = ${t} AND m.sent_at >= ${sinceIso}::timestamptz
      GROUP BY 1 ORDER BY 2 DESC`),
    db().execute<{ created: number; won: number; lost: number; open: number; won_amount: string | null; open_amount: string | null; from_ai: number }>(sql`
      SELECT count(*)::int AS created,
        count(*) FILTER (WHERE stage = 'won')::int AS won,
        count(*) FILTER (WHERE stage = 'lost')::int AS lost,
        count(*) FILTER (WHERE stage NOT IN ('won','lost'))::int AS open,
        sum(amount) FILTER (WHERE stage = 'won') AS won_amount,
        sum(amount) FILTER (WHERE stage NOT IN ('won','lost')) AS open_amount,
        count(*) FILTER (WHERE source = 'ai')::int AS from_ai
      FROM opportunities WHERE tenant_id = ${t} AND created_at >= ${sinceIso}::timestamptz`),
    db()
      .select({
        id: users.id,
        name: users.name,
        awaiting: sql<number>`(select count(*)::int from threads th where th.assigned_to = "users"."id" and th.awaiting_reply and not th.is_closed)`,
        assigned: sql<number>`(select count(*)::int from threads th where th.assigned_to = "users"."id" and th.last_message_at >= ${sinceIso}::timestamptz)`,
        openTasks: sql<number>`(select count(*)::int from tasks k where k.assigned_to = "users"."id" and k.status = 'open')`,
        overdue: sql<number>`(select count(*)::int from tasks k where k.assigned_to = "users"."id" and k.status = 'open' and k.due_at < now())`,
        doneTasks: sql<number>`(select count(*)::int from tasks k where k.assigned_to = "users"."id" and k.status = 'done' and k.completed_at >= ${sinceIso}::timestamptz)`,
        openOpps: sql<number>`(select count(*)::int from opportunities o where o.owner_id = "users"."id" and o.stage not in ('won','lost'))`,
        reviews: sql<number>`(select count(*)::int from review_items ri where ri.reviewed_by = "users"."id" and ri.reviewed_at >= ${sinceIso}::timestamptz)`,
      })
      .from(users)
      .where(and(eq(users.tenantId, t), eq(users.isActive, true)))
      .orderBy(users.name),
    db().execute<{ approved: number; corrected: number; rejected: number; pending: number; prefilter: number; llm: number }>(sql`
      SELECT
        (SELECT count(*)::int FROM review_items WHERE tenant_id = ${t} AND status = 'approved' AND reviewed_at >= ${sinceIso}::timestamptz) AS approved,
        (SELECT count(*)::int FROM review_items WHERE tenant_id = ${t} AND status = 'corrected' AND reviewed_at >= ${sinceIso}::timestamptz) AS corrected,
        (SELECT count(*)::int FROM review_items WHERE tenant_id = ${t} AND status = 'rejected' AND reviewed_at >= ${sinceIso}::timestamptz) AS rejected,
        (SELECT count(*)::int FROM review_items WHERE tenant_id = ${t} AND status = 'pending') AS pending,
        (SELECT count(*)::int FROM ai_results WHERE tenant_id = ${t} AND source = 'prefilter' AND created_at >= ${sinceIso}::timestamptz) AS prefilter,
        (SELECT count(*)::int FROM ai_results WHERE tenant_id = ${t} AND source = 'llm' AND created_at >= ${sinceIso}::timestamptz) AS llm`),
    countUnanswered(db(), { tenantId: t, mailboxIds: null, thresholdHours: s.replyThresholdHours }),
  ]);

  const r = response[0] ?? { total: 0, answered: 0, median: null, avg: null, within: 0 };
  const f = funnel[0] ?? { created: 0, won: 0, lost: 0, open: 0, won_amount: null, open_amount: null, from_ai: 0 };
  const q = quality[0] ?? { approved: 0, corrected: 0, rejected: 0, pending: 0, prefilter: 0, llm: 0 };
  const pct = (a: number, b: number) => (b ? `%${Math.round((a / b) * 100)}` : "—");

  // Günlük hacim: boş günler de görünsün
  const byDay = new Map(volume.map((v) => [v.day, v]));
  const series: { day: string; date: Date; inbound: number; outbound: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000);
    const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(d);
    series.push({ day: key, date: d, inbound: byDay.get(key)?.inbound ?? 0, outbound: byDay.get(key)?.outbound ?? 0 });
  }
  const maxDay = Math.max(1, ...series.map((x) => x.inbound));
  const totalIn = series.reduce((a, x) => a + x.inbound, 0);
  const catTotal = cats.reduce((a, c) => a + c.n, 0);
  const maxCat = Math.max(1, ...cats.map((c) => c.n));
  const reviewed = q.approved + q.corrected + q.rejected;

  return (
    <div className="max-w-6xl space-y-8">
      <PageHeader title="Raporlar" description={`Son ${days} gün`}>
        <div className="flex gap-1 text-sm">
          {PERIODS.map((p) => (
            <Link key={p} href={`/raporlar?donem=${p}`} className={cn("rounded-md px-3 py-1.5", p === days ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
              {p} gün
            </Link>
          ))}
        </div>
      </PageHeader>

      <Section title="Yanıt performansı">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Ortanca ilk yanıt süresi" value={duration(r.median == null ? null : Number(r.median))} />
          <Stat label={`${s.replyThresholdHours} saat içinde yanıtlanan`} value={pct(r.within, r.total)} />
          <Stat label="Yanıtlanan müşteri konuşması" value={`${r.answered}/${r.total}`} />
          <Stat label={`Şu an ${s.replyThresholdHours} saattir yanıtsız`} value={unanswered} tone={unanswered ? "warning" : "default"} />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          İlk yanıt süresi: konuşmadaki ilk müşteri mailinden Gönderilmişler'deki ilk yanıta kadar geçen süre (takvim saati). Ortalama {duration(r.avg == null ? null : Number(r.avg))}. Otomatik ve
          pazaryeri mailleri hariç.
        </p>
      </Section>

      <Section title={`Günlük gelen mail (${totalIn.toLocaleString("tr-TR")})`}>
        {totalIn ? (
          <figure className="rounded-lg border p-4">
            <div className="flex h-40 items-end gap-[2px]" role="img" aria-label={`Son ${days} günde günlük gelen mail sayısı, en yüksek ${maxDay}`}>
              {series.map((x) => (
                <div key={x.day} className="group relative flex h-full flex-1 items-end" title={`${dayf.format(x.date)}: ${x.inbound} gelen, ${x.outbound} giden`}>
                  <div className="w-full rounded-t-[4px] bg-[var(--chart-bar)] group-hover:opacity-80" style={{ height: `${(x.inbound / maxDay) * 100}%`, minHeight: x.inbound ? 2 : 0 }} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between border-t pt-1 text-[11px] text-muted-foreground">
              <span>{dayf.format(series[0]!.date)}</span>
              <span>en yüksek: {maxDay}/gün</span>
              <span>{dayf.format(series[series.length - 1]!.date)}</span>
            </div>
          </figure>
        ) : (
          <Empty>Bu dönemde mail yok.</Empty>
        )}
      </Section>

      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="Kategori dağılımı">
          {cats.length ? (
            <div className="space-y-1.5 rounded-lg border p-4">
              {cats.map((c) => (
                <div key={c.category} className="grid grid-cols-[140px_1fr_64px] items-center gap-2 text-sm" title={`${label(c.category)}: ${c.n}`}>
                  <span className="truncate">{label(c.category)}</span>
                  <div className="h-3 rounded-r-[4px] bg-[var(--chart-bar)]" style={{ width: `${Math.max(2, (c.n / maxCat) * 100)}%` }} />
                  <span className="text-right tabular-nums text-muted-foreground">
                    {c.n} <span className="text-xs">({pct(c.n, catTotal)})</span>
                  </span>
                </div>
              ))}
              <p className="pt-2 text-xs text-muted-foreground">
                {q.prefilter + q.llm ? `${pct(q.prefilter, q.prefilter + q.llm)} ön filtreyle AI'a gönderilmeden ayıklandı.` : ""}
              </p>
            </div>
          ) : (
            <Empty>Henüz sınıflandırılmış mail yok.</Empty>
          )}
        </Section>

        <Section title="Teklif → satış">
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Açılan fırsat" value={f.created} />
            <Stat label="Kazanılan / kapanan" value={pct(f.won, f.won + f.lost)} />
            <Stat label="Kazanılan tutar" value={amount(f.won_amount ?? 0)} />
            <Stat label="Açık fırsat tutarı" value={amount(f.open_amount ?? 0)} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Bu dönemde açılan {f.created} fırsatın {f.from_ai} tanesi AI önerisinden geldi; {f.won} kazanıldı, {f.lost} kaybedildi, {f.open} açık.
          </p>
        </Section>
      </div>

      <Section title="Çalışan yükü">
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-4 py-2 font-normal">Kişi</th>
                <th className="font-normal">Yanıt bekleyen</th>
                <th className="font-normal">Atanan konuşma ({days} g)</th>
                <th className="font-normal">Açık görev</th>
                <th className="font-normal">Geciken</th>
                <th className="font-normal">Tamamlanan ({days} g)</th>
                <th className="font-normal">Açık fırsat</th>
                <th className="pr-4 font-normal">Onayladığı öneri</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {load.map((u) => (
                <tr key={u.id} className="border-b last:border-0">
                  <td className="px-4 py-2 font-medium">{u.name}</td>
                  <td className={cn(u.awaiting > 0 && "font-medium")}>{u.awaiting}</td>
                  <td>{u.assigned}</td>
                  <td>{u.openTasks}</td>
                  <td className={cn(u.overdue > 0 && "font-medium text-red-600 dark:text-red-400")}>{u.overdue}</td>
                  <td>{u.doneTasks}</td>
                  <td>{u.openOpps}</td>
                  <td className="pr-4">{u.reviews}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="AI kalitesi">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Olduğu gibi onaylanan" value={pct(q.approved, reviewed)} />
          <Stat label="Düzeltilerek onaylanan" value={pct(q.corrected, reviewed)} />
          <Stat label="Reddedilen" value={pct(q.rejected, reviewed)} />
          <Stat label="Bekleyen öneri" value={q.pending} />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{reviewed} öneri işlendi. Düzeltme ve red oranı yüksekse sınıf listesi ya da prompt iyileştirilmeli.</p>
      </Section>
    </div>
  );
}
