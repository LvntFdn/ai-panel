import Link from "next/link";
import { CATEGORIES } from "@ai-panel/ai/categories";
import type { ReviewProposal } from "@ai-panel/ai/review";
import { and, companies, contacts, desc, eq, inArray, isNull, messages, ne, opportunities, or, reviewItems, threads, users } from "@ai-panel/db";
import { Empty, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { dateTime, inputDate } from "@/lib/format";
import { accessibleMailboxIds } from "@/lib/mailbox-access";
import { can } from "@/lib/permissions";
import { tenantMembers } from "@/lib/records";
import { requirePermission, requireTenant } from "@/lib/session";
import { labeler } from "@/lib/tenant";
import { cn } from "@/lib/utils";
import { ReviewCard, type ReviewView } from "./review-card";

export const metadata = { title: "Onay kuyruğu · AI Operasyon Paneli" };

const STATUS_LABEL = { approved: "Onaylandı", corrected: "Düzeltildi", rejected: "Reddedildi", pending: "Bekliyor" } as const;

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ durum?: string }> }) {
  await requirePermission("review.act");
  const user = await requireTenant();
  const sp = await searchParams;
  const history = sp.durum === "gecmis";
  const boxes = await accessibleMailboxIds(user);
  const boxFilter = user.role === "tenant_admin" ? undefined : or(isNull(reviewItems.threadId), boxes.length ? inArray(threads.mailboxId, boxes) : isNull(reviewItems.id));

  const rows = await db()
    .select({ r: reviewItems, subject: threads.subject, from: messages.fromAddress, fromName: messages.fromName, snippet: messages.snippet, assignedTo: threads.assignedTo, reviewer: users.name })
    .from(reviewItems)
    .leftJoin(threads, eq(threads.id, reviewItems.threadId))
    .leftJoin(messages, eq(messages.id, reviewItems.messageId))
    .leftJoin(users, eq(users.id, reviewItems.reviewedBy))
    .where(and(eq(reviewItems.tenantId, user.tenantId), history ? ne(reviewItems.status, "pending") : eq(reviewItems.status, "pending"), boxFilter))
    .orderBy(history ? desc(reviewItems.reviewedAt) : desc(reviewItems.createdAt))
    .limit(history ? 100 : 50);

  const label = await labeler(user.tenantId);
  const tabs = (
    <div className="flex gap-1 text-sm">
      <Link href="/onay" className={cn("rounded-md px-3 py-1.5", !history ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
        Bekleyen
      </Link>
      <Link href="/onay?durum=gecmis" className={cn("rounded-md px-3 py-1.5", history ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
        Geçmiş
      </Link>
    </div>
  );

  if (history) {
    return (
      <div className="max-w-4xl space-y-4">
        <PageHeader title="Onay kuyruğu" description="Son işlenen 100 öneri">
          {tabs}
        </PageHeader>
        {rows.length ? (
          <ul className="divide-y rounded-lg border text-sm">
            {rows.map(({ r, subject, from, reviewer }) => {
              const p = r.proposal as unknown as ReviewProposal;
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                  <Badge tone={r.status === "rejected" ? "danger" : r.status === "corrected" ? "warning" : "success"}>{STATUS_LABEL[r.status]}</Badge>
                  <span className="min-w-0 flex-1 truncate">
                    {r.threadId ? (
                      <Link href={`/gelen-kutusu/${r.threadId}`} className="hover:underline">
                        {subject || "(konu yok)"}
                      </Link>
                    ) : (
                      subject
                    )}{" "}
                    <span className="text-muted-foreground">· {from} · {label(p.classification?.category)}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {reviewer} · {dateTime(r.reviewedAt)}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>Henüz işlenmiş öneri yok.</Empty>
        )}
      </div>
    );
  }

  // Öneride geçen mevcut kayıtların adları
  const proposals = rows.map((x) => x.r.proposal as unknown as ReviewProposal);
  const ids = (f: (p: ReviewProposal) => string | null | undefined) => [...new Set(proposals.map(f).filter((x): x is string => !!x))];
  const [cos, cts, ops, members] = await Promise.all([
    ids((p) => p.company?.existingId).length
      ? db().select({ id: companies.id, name: companies.name }).from(companies).where(and(eq(companies.tenantId, user.tenantId), inArray(companies.id, ids((p) => p.company?.existingId))))
      : [],
    ids((p) => p.contact?.existingId).length
      ? db().select({ id: contacts.id, name: contacts.name, email: contacts.email }).from(contacts).where(and(eq(contacts.tenantId, user.tenantId), inArray(contacts.id, ids((p) => p.contact?.existingId))))
      : [],
    ids((p) => p.opportunity?.existingId).length
      ? db()
          .select({ id: opportunities.id, title: opportunities.title })
          .from(opportunities)
          .where(and(eq(opportunities.tenantId, user.tenantId), inArray(opportunities.id, ids((p) => p.opportunity?.existingId))))
      : [],
    tenantMembers(user.tenantId),
  ]);

  const tomorrow = inputDate(new Date(Date.now() + 86_400_000));
  const views: ReviewView[] = rows.map(({ r, subject, from, fromName, snippet, assignedTo }, i) => {
    const p = proposals[i]!;
    const ct = cts.find((c) => c.id === p.contact?.existingId);
    return {
      id: r.id,
      kind: r.kind,
      createdAt: dateTime(r.createdAt),
      threadId: r.threadId,
      subject,
      from: fromName ? `${fromName} <${from}>` : (from ?? p.sender.email),
      snippet,
      proposal: p,
      existing: {
        company: cos.find((c) => c.id === p.company?.existingId)?.name ?? null,
        contact: ct ? ct.name || ct.email : null,
        opportunity: ops.find((o) => o.id === p.opportunity?.existingId)?.title ?? null,
      },
      defaultAssignee: assignedTo,
      defaultDue: p.task?.dueInDays === 0 ? inputDate(new Date()) : tomorrow,
    };
  });

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Onay kuyruğu" description="AI'ın önerdiği kayıtlar siz onaylamadan oluşturulmaz.">
        {tabs}
      </PageHeader>
      {views.length ? (
        <div className="space-y-4">
          {views.map((v) => (
            <ReviewCard
              key={v.id}
              r={v}
              categories={CATEGORIES.map((c) => ({ value: c, label: label(c) }))}
              members={members.map((m) => ({ value: m.id, label: m.name }))}
              canOpportunity={can(user.role, "opportunities.edit")}
              canTask={can(user.role, "tasks.edit")}
            />
          ))}
        </div>
      ) : (
        <Empty>Onay bekleyen öneri yok. 🎉</Empty>
      )}
    </div>
  );
}
