import Link from "next/link";
import { and, desc, eq, inArray, opportunities, sql, tasks, threads, users } from "@ai-panel/db";
import { CategoryBadge } from "@/components/ai-badges";
import { Section } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { amount, dayDate, relativeTime } from "@/lib/format";
import { accessibleMailboxIds } from "@/lib/mailbox-access";
import { can } from "@/lib/permissions";
import type { CurrentUser } from "@/lib/session";
import { STAGE_LABELS } from "@/lib/stages";
import { labeler } from "@/lib/tenant";
import { cn } from "@/lib/utils";

/** Firma ya da kişi kartı: yazışma geçmişi (kutu erişimine göre), fırsatlar, görevler. */
export async function CustomerActivity({ user, by }: { user: CurrentUser & { tenantId: string }; by: { companyId?: string; contactId?: string } }) {
  const t = user.tenantId;
  const boxes = await accessibleMailboxIds(user);
  const ownerCond = (col: { companyId: unknown; contactId: unknown }) =>
    by.companyId ? eq(col.companyId as typeof threads.companyId, by.companyId) : eq(col.contactId as typeof threads.contactId, by.contactId!);

  const [ths, opps, tks, label] = await Promise.all([
    can(user.role, "inbox.view") && boxes.length
      ? db()
          .select()
          .from(threads)
          .where(and(eq(threads.tenantId, t), inArray(threads.mailboxId, boxes), ownerCond(threads)))
          .orderBy(desc(threads.lastMessageAt))
          .limit(50)
      : Promise.resolve([]),
    can(user.role, "opportunities.view")
      ? db()
          .select()
          .from(opportunities)
          .where(and(eq(opportunities.tenantId, t), ownerCond(opportunities)))
          .orderBy(desc(opportunities.createdAt))
      : Promise.resolve([]),
    db()
      .select({ id: tasks.id, title: tasks.title, status: tasks.status, dueAt: tasks.dueAt, assignee: users.name })
      .from(tasks)
      .leftJoin(users, eq(users.id, tasks.assignedTo))
      .where(and(eq(tasks.tenantId, t), ownerCond(tasks)))
      .orderBy(sql`${tasks.status} = 'open' desc`, desc(tasks.createdAt))
      .limit(30),
    labeler(t),
  ]);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Section title={`Yazışmalar (${ths.length})`}>
        {ths.length ? (
          <ul className="divide-y rounded-lg border">
            {ths.map((th) => (
              <li key={th.id}>
                <Link href={`/gelen-kutusu/${th.id}`} className="block space-y-0.5 px-4 py-3 hover:bg-accent/60">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium">{th.subject || "(konu yok)"}</span>
                    <CategoryBadge category={th.aiCategory} label={label(th.aiCategory)} />
                    {th.awaitingReply && <Badge tone="warning">Yanıt bekliyor</Badge>}
                    <span className="ml-auto text-xs text-muted-foreground">{relativeTime(th.lastMessageAt)}</span>
                  </div>
                  {th.aiSummary && <p className="line-clamp-2 text-xs text-muted-foreground">{th.aiSummary}</p>}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">Görebildiğiniz kutularda yazışma yok.</p>
        )}
      </Section>
      <div className="space-y-6">
        {can(user.role, "opportunities.view") && (
          <Section title="Fırsatlar">
            {opps.length ? (
              <ul className="divide-y rounded-lg border text-sm">
                {opps.map((o) => (
                  <li key={o.id}>
                    <Link href={`/firsatlar/${o.id}`} className="block px-4 py-2.5 hover:bg-accent/60">
                      <div className="font-medium">{o.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {STAGE_LABELS[o.stage]}
                        {o.amount ? ` · ${amount(o.amount, o.currency)}` : ""}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">Fırsat yok.</p>
            )}
          </Section>
        )}
        <Section title="Görevler">
          {tks.length ? (
            <ul className="divide-y rounded-lg border text-sm">
              {tks.map((k) => (
                <li key={k.id} className={cn("px-4 py-2.5", k.status !== "open" && "text-muted-foreground line-through")}>
                  <div>{k.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {k.assignee ?? "Atanmamış"}
                    {k.dueAt ? ` · ${dayDate(k.dueAt)}` : ""}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">Görev yok.</p>
          )}
        </Section>
      </div>
    </div>
  );
}
