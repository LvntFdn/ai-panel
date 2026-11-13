import Link from "next/link";
import { asc, eq, mailboxAccess, mailboxes, messages, sql, threads, users } from "@ai-panel/db";
import { AutoRefresh } from "@/components/auto-refresh";
import { db } from "@/lib/db";
import { dateTime, relativeTime } from "@/lib/format";
import { ROLE_LABELS, type Role } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/session";
import { AddMailboxForm } from "./add-mailbox-form";
import { MailboxCard, type MailboxView, type TenantUser } from "./mailbox-card";

export const metadata = { title: "Posta kutuları · AI Operasyon Paneli" };

export default async function MailboxesPage() {
  await requirePermission("settings.manage");
  const user = await requireTenant();
  const t = user.tenantId;

  const [rows, msgCounts, threadCounts, access, tenantUsers] = await Promise.all([
    db().select().from(mailboxes).where(eq(mailboxes.tenantId, t)).orderBy(asc(mailboxes.createdAt)),
    db()
      .select({ id: messages.mailboxId, n: sql<number>`count(*)::int` })
      .from(messages)
      .where(eq(messages.tenantId, t))
      .groupBy(messages.mailboxId),
    db()
      .select({
        id: threads.mailboxId,
        n: sql<number>`count(*)::int`,
        awaiting: sql<number>`count(*) filter (where ${threads.awaitingReply})::int`,
      })
      .from(threads)
      .where(eq(threads.tenantId, t))
      .groupBy(threads.mailboxId),
    db().select().from(mailboxAccess).where(eq(mailboxAccess.tenantId, t)),
    db()
      .select({ id: users.id, name: users.name, email: users.email, role: users.role })
      .from(users)
      .where(eq(users.tenantId, t))
      .orderBy(asc(users.name)),
  ]);

  const now = new Date();
  const views: MailboxView[] = rows.map((m) => {
    const tc = threadCounts.find((x) => x.id === m.id);
    return {
      id: m.id,
      email: m.email,
      displayName: m.displayName,
      host: `${m.imapHost}:${m.imapPort}${m.imapSecure ? " (SSL)" : ""}`,
      status: m.status,
      errorKind: m.errorKind,
      lastError: m.lastError,
      lastSynced: relativeTime(m.lastSyncedAt, now),
      lastSyncedTitle: dateTime(m.lastSyncedAt),
      neverSynced: !m.lastSyncedAt,
      sentFolder: m.sentFolder,
      messageCount: msgCounts.find((x) => x.id === m.id)?.n ?? 0,
      threadCount: tc?.n ?? 0,
      awaitingCount: tc?.awaiting ?? 0,
      accessUserIds: access.filter((a) => a.mailboxId === m.id).map((a) => a.userId),
    };
  });
  const people: TenantUser[] = tenantUsers.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    roleLabel: ROLE_LABELS[u.role as Role],
    isAdmin: u.role === "tenant_admin",
  }));

  return (
    <div className="max-w-4xl space-y-6">
      <AutoRefresh seconds={20} />
      <div>
        <Link href="/ayarlar" className="text-sm text-muted-foreground hover:underline">
          ← Ayarlar
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Posta kutuları</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Eklenen kutular 2 dakikada bir okunur. İlk eklemede son 30 günün gelen ve gönderilen mailleri alınır.
        </p>
      </div>

      <AddMailboxForm />

      {views.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">Henüz posta kutusu eklenmedi.</div>
      ) : (
        <div className="space-y-4">
          {views.map((v) => (
            <MailboxCard key={v.id} mb={v} users={people} />
          ))}
        </div>
      )}
    </div>
  );
}
