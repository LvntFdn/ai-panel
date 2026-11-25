import Link from "next/link";
import { and, dailySummaries, desc, eq, inArray, messages, sql, tasks, users } from "@ai-panel/db";
import {
  countUnanswered,
  followUpOpportunities,
  overdueTasks,
  pendingReviewCount,
  quoteThreadsSince,
  unansweredThreads,
  urgentThreads,
} from "@ai-panel/db/insights";
import { AutoRefresh } from "@/components/auto-refresh";
import { Empty, Notice, PageHeader, Section, Stat } from "@/components/page-header";
import { ThreadList } from "@/components/thread-list";
import { db } from "@/lib/db";
import { dateTime, dayDate, inputDate, relativeTime } from "@/lib/format";
import { accessibleMailboxIds } from "@/lib/mailbox-access";
import { can } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/session";
import { getSettings, labeler } from "@/lib/tenant";
import { workerStatus } from "@/lib/worker-status";

export const metadata = { title: "Bugün · AI Operasyon Paneli" };

export default async function TodayPage() {
  await requirePermission("today.view");
  const user = await requireTenant();
  const admin = user.role === "tenant_admin";
  const t = user.tenantId;
  const now = new Date();
  const startOfDay = new Date(`${inputDate(now)}T00:00:00+03:00`);

  const [s, label, boxList] = await Promise.all([getSettings(t), labeler(t), accessibleMailboxIds(user)]);
  const boxes = admin ? null : boxList;
  const mine = admin ? undefined : user.id;
  const linkable = can(user.role, "inbox.view");

  const [summary, urgent, unanswered, unansweredTotal, quotes, overdue, follow, reviews, myToday, pendingAi, status] = await Promise.all([
    db().query.dailySummaries.findFirst({ where: eq(dailySummaries.tenantId, t), orderBy: desc(dailySummaries.createdAt) }),
    urgentThreads(db(), { tenantId: t, mailboxIds: boxes, limit: 8 }),
    unansweredThreads(db(), { tenantId: t, mailboxIds: boxes, thresholdHours: s.replyThresholdHours, limit: 8, now }),
    countUnanswered(db(), { tenantId: t, mailboxIds: boxes, thresholdHours: s.replyThresholdHours, now }),
    quoteThreadsSince(db(), { tenantId: t, mailboxIds: boxes, since: startOfDay, limit: 8 }),
    overdueTasks(db(), { tenantId: t, assignedTo: mine, limit: 8, now }),
    followUpOpportunities(db(), { tenantId: t, followUpDays: s.followUpDays, ownerId: user.role === "sales" ? user.id : undefined, limit: 8, now }),
    can(user.role, "review.act") ? pendingReviewCount(db(), { tenantId: t, mailboxIds: boxes }) : Promise.resolve(0),
    db()
      .select({ id: tasks.id, title: tasks.title, dueAt: tasks.dueAt, assignee: users.name })
      .from(tasks)
      .leftJoin(users, eq(users.id, tasks.assignedTo))
      .where(
        and(
          eq(tasks.tenantId, t),
          eq(tasks.status, "open"),
          mine ? eq(tasks.assignedTo, mine) : undefined,
          sql`${tasks.dueAt} >= ${now.toISOString()}::timestamptz AND ${tasks.dueAt} < ${new Date(startOfDay.getTime() + 86_400_000).toISOString()}::timestamptz`,
        ),
      )
      .limit(8),
    admin
      ? db()
          .select({ n: sql<number>`count(*)::int`, deferred: sql<number>`count(*) filter (where ${messages.aiStatus} = 'deferred')::int` })
          .from(messages)
          .where(and(eq(messages.tenantId, t), inArray(messages.aiStatus, ["pending", "deferred"])))
      : Promise.resolve([{ n: 0, deferred: 0 }]),
    admin ? workerStatus() : Promise.resolve(null),
  ]);
  const ai = pendingAi[0] ?? { n: 0, deferred: 0 };

  return (
    <div className="max-w-6xl space-y-6">
      <AutoRefresh seconds={60} />
      <PageHeader title="Bugün" description={`${dayDate(now)} · Yanıt eşiği ${s.replyThresholdHours} saat`} />

      {admin && !status && <Notice tone="warning">Arka plan servisi (worker) son 5 dakikada durum bildirmedi. Mailler senkronlanmıyor olabilir.</Notice>}
      {admin && status && !status.aiProvider && (
        <Notice tone="warning">
          AI kapalı: sunucuda Anthropic API anahtarı tanımlı değil. Mailler alınıyor ve otomatik bildirimler ayıklanıyor; sınıflandırma, özet ve öneriler anahtar eklenince
          başlayacak{ai.deferred ? ` (${ai.deferred} mail bekliyor)` : ""}.
        </Notice>
      )}
      {admin && status?.aiProvider && ai.deferred > 0 && <Notice tone="warning">{ai.deferred} mail AI işlemesi için bekliyor (aylık limit dolmuş olabilir). Ayarlar → AI kullanımı.</Notice>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Acil" value={urgent.length} tone={urgent.length ? "danger" : "default"} href={linkable ? "/gelen-kutusu?oncelik=acil" : undefined} />
        <Stat label={`${s.replyThresholdHours} saattir yanıtsız`} value={unansweredTotal} tone={unansweredTotal ? "warning" : "default"} href={linkable ? "/gelen-kutusu?filtre=yanitsiz" : undefined} />
        <Stat label="Bugünkü teklif istekleri" value={quotes.length} href={linkable ? "/gelen-kutusu?kategori=quote_request" : undefined} />
        <Stat label="Geciken görev" value={overdue.length} tone={overdue.length ? "warning" : "default"} href={can(user.role, "tasks.view") ? "/gorevler?durum=geciken" : undefined} />
        <Stat label="Onay bekleyen" value={reviews} href={can(user.role, "review.act") ? "/onay" : undefined} />
      </div>

      {admin && (
        <Section title="AI günlük özet" action={summary && <span className="text-xs text-muted-foreground">{dateTime(summary.createdAt)}</span>}>
          {summary?.summary ? (
            <div className="whitespace-pre-line rounded-lg border bg-muted/30 p-4 text-sm leading-relaxed">{summary.summary}</div>
          ) : (
            <Empty>
              {summary
                ? "Bugünün özeti AI olmadan oluşturuldu (anahtar yok ya da mail yoktu)."
                : `Sabah özeti her iş günü saat ${String(s.digest.hour).padStart(2, "0")}:00'da hazırlanır ve mail ile gönderilir.`}
            </Empty>
          )}
        </Section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Acil" action={linkable && <Link href="/gelen-kutusu?oncelik=acil" className="text-xs text-muted-foreground hover:underline">Tümü</Link>}>
          <ThreadList items={urgent} label={label} linkable={linkable} empty="Yanıt bekleyen acil mail yok." now={now} />
        </Section>
        <Section
          title={`${s.replyThresholdHours} saattir yanıtsız (${unansweredTotal})`}
          action={linkable && <Link href="/gelen-kutusu?filtre=yanitsiz" className="text-xs text-muted-foreground hover:underline">Tümü</Link>}
        >
          <ThreadList items={unanswered} label={label} linkable={linkable} empty="Eşiği aşan yanıtsız konuşma yok." now={now} />
        </Section>
        <Section title="Bugünkü teklif istekleri">
          <ThreadList items={quotes} label={label} linkable={linkable} empty="Bugün teklif isteği gelmedi." now={now} />
        </Section>
        <div className="space-y-6">
          <Section title="Takip edilmesi gereken teklifler" action={can(user.role, "opportunities.view") && <Link href="/firsatlar" className="text-xs text-muted-foreground hover:underline">Fırsatlar</Link>}>
            {follow.length ? (
              <ul className="divide-y rounded-lg border">
                {follow.map((f) => (
                  <li key={f.id} className="px-4 py-3 text-sm">
                    <Link href={`/firsatlar/${f.id}`} className="font-medium hover:underline">
                      {f.title}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      Teklif {relativeTime(f.lastActivityAt, now)} gönderildi, cevap yok{f.ownerName ? ` · ${f.ownerName}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">{s.followUpDays} günden uzun süredir cevap bekleyen teklif yok.</p>
            )}
          </Section>
          <Section title="Görevler" action={can(user.role, "tasks.view") && <Link href="/gorevler" className="text-xs text-muted-foreground hover:underline">Görevler</Link>}>
            {overdue.length || myToday.length ? (
              <ul className="divide-y rounded-lg border">
                {overdue.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="truncate">{x.title}</span>
                    <span className="shrink-0 text-xs text-red-600 dark:text-red-400">
                      {relativeTime(x.dueAt, now)} gecikti{x.assigneeName && admin ? ` · ${x.assigneeName}` : ""}
                    </span>
                  </li>
                ))}
                {myToday.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="truncate">{x.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">bugün{x.assignee && admin ? ` · ${x.assignee}` : ""}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">Geciken ya da bugün biten görev yok.</p>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
