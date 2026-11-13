import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq, mailboxes, messages, threads } from "@ai-panel/db";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { dateTime } from "@/lib/format";
import { accessibleMailboxIds } from "@/lib/mailbox-access";
import { requirePermission, requireTenant } from "@/lib/session";
import { cn } from "@/lib/utils";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ThreadPage({ params }: { params: Promise<{ threadId: string }> }) {
  await requirePermission("inbox.view");
  const user = await requireTenant();
  const { threadId } = await params;
  if (!UUID.test(threadId)) notFound();

  const thread = await db().query.threads.findFirst({ where: and(eq(threads.id, threadId), eq(threads.tenantId, user.tenantId)) });
  // Erişimi olmayan kutunun konuşması "yok" gibi davranır (varlığı da sızmasın)
  if (!thread || !(await accessibleMailboxIds(user)).includes(thread.mailboxId)) notFound();

  const [box, msgs] = await Promise.all([
    db().query.mailboxes.findFirst({ where: eq(mailboxes.id, thread.mailboxId), columns: { email: true, displayName: true } }),
    db().select().from(messages).where(eq(messages.threadId, thread.id)).orderBy(asc(messages.sentAt)),
  ]);

  return (
    <div className="max-w-4xl space-y-4">
      <Link href="/gelen-kutusu" className="text-sm text-muted-foreground hover:underline">
        ← Gelen kutusu
      </Link>
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{thread.subject || "(konu yok)"}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{box?.displayName || box?.email}</span>
          <span>·</span>
          <span>{thread.messageCount} mail</span>
          {thread.awaitingReply && <Badge tone="warning">Yanıt bekliyor</Badge>}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">AI özeti ve önerilen aksiyonlar bir sonraki aşamada (Faz 3) burada görünecek.</p>
      </div>

      <ol className="space-y-3">
        {msgs.map((m) => (
          <li key={m.id} className={cn("rounded-lg border p-4", m.direction === "outbound" && "bg-muted/40")}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-sm">
                <span className="font-medium">{m.fromName || m.fromAddress}</span>
                {m.fromName && <span className="text-muted-foreground"> &lt;{m.fromAddress}&gt;</span>}
                {m.direction === "outbound" && <Badge className="ml-2">Gönderilen</Badge>}
              </div>
              <time className="text-xs text-muted-foreground">{dateTime(m.sentAt)}</time>
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              Kime: {m.to.map((a) => a.name || a.address).join(", ") || "—"}
              {m.cc.length > 0 && <> · Bilgi: {m.cc.map((a) => a.name || a.address).join(", ")}</>}
            </div>
            <div className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed">{m.textBody || "(boş)"}</div>
            {m.attachments.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                {m.attachments.map((a, i) => (
                  <span key={i} className="rounded border px-2 py-1">
                    📎 {a.filename || "ek"} ({Math.max(1, Math.round(a.size / 1024))} KB)
                  </span>
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
