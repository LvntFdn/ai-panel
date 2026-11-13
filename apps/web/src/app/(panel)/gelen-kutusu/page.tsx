import Link from "next/link";
import { and, desc, eq, inArray, mailboxes, messages, sql, threads } from "@ai-panel/db";
import { AutoRefresh } from "@/components/auto-refresh";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { shortDate } from "@/lib/format";
import { accessibleMailboxIds } from "@/lib/mailbox-access";
import { can } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata = { title: "Gelen kutusu · AI Operasyon Paneli" };

const PAGE_SIZE = 50;

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ filtre?: string; kutu?: string; sayfa?: string }> }) {
  await requirePermission("inbox.view");
  const user = await requireTenant();
  const sp = await searchParams;
  const onlyAwaiting = sp.filtre === "yanit-bekleyen";
  const page = Math.max(1, Number(sp.sayfa) || 1);

  const allowed = await accessibleMailboxIds(user);
  const boxes = allowed.length
    ? await db()
        .select({ id: mailboxes.id, email: mailboxes.email, displayName: mailboxes.displayName })
        .from(mailboxes)
        .where(inArray(mailboxes.id, allowed))
    : [];
  const boxIds = sp.kutu && allowed.includes(sp.kutu) ? [sp.kutu] : allowed;

  const where = and(
    eq(threads.tenantId, user.tenantId),
    boxIds.length ? inArray(threads.mailboxId, boxIds) : sql`false`,
    onlyAwaiting ? eq(threads.awaitingReply, true) : undefined,
  );

  const [rows, [{ total } = { total: 0 }]] = await Promise.all([
    db()
      .select()
      .from(threads)
      .where(where)
      .orderBy(desc(threads.lastMessageAt))
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE),
    db().select({ total: sql<number>`count(*)::int` }).from(threads).where(where),
  ]);
  const hasNext = rows.length > PAGE_SIZE;
  const list = rows.slice(0, PAGE_SIZE);

  // Her konuşmanın son maili (gönderen + önizleme)
  const last = list.length
    ? await db()
        .selectDistinctOn([messages.threadId], {
          threadId: messages.threadId,
          fromName: messages.fromName,
          fromAddress: messages.fromAddress,
          direction: messages.direction,
          snippet: messages.snippet,
        })
        .from(messages)
        .where(inArray(messages.threadId, list.map((t) => t.id)))
        .orderBy(messages.threadId, desc(messages.sentAt))
    : [];
  const lastBy = new Map(last.map((l) => [l.threadId, l]));
  const boxBy = new Map(boxes.map((b) => [b.id, b.displayName || b.email]));

  const qs = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { filtre: sp.filtre, kutu: sp.kutu, ...o };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const now = new Date();

  return (
    <div className="max-w-5xl space-y-4">
      <AutoRefresh seconds={30} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Gelen kutusu</h1>
          <p className="mt-1 text-sm text-muted-foreground">{total.toLocaleString("tr-TR")} konuşma</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href={`/gelen-kutusu${qs({ filtre: undefined, sayfa: undefined })}`} className={cn("rounded-md px-3 py-1.5", !onlyAwaiting ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
            Tümü
          </Link>
          <Link href={`/gelen-kutusu${qs({ filtre: "yanit-bekleyen", sayfa: undefined })}`} className={cn("rounded-md px-3 py-1.5", onlyAwaiting ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
            Yanıt bekleyen
          </Link>
          {boxes.length > 1 && (
            <span className="flex items-center gap-1 text-muted-foreground">
              ·
              {[{ id: undefined, label: "Tüm kutular" }, ...boxes.map((b) => ({ id: b.id, label: b.displayName || b.email }))].map((b) => (
                <Link
                  key={b.id ?? "all"}
                  href={`/gelen-kutusu${qs({ kutu: b.id, sayfa: undefined })}`}
                  className={cn("rounded-md px-2 py-1.5", sp.kutu === b.id ? "bg-accent font-medium text-foreground" : "hover:bg-accent")}
                >
                  {b.label}
                </Link>
              ))}
            </span>
          )}
        </div>
      </div>

      {allowed.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          {can(user.role, "settings.manage") ? (
            <>
              Henüz posta kutusu yok. <Link href="/ayarlar/posta-kutulari" className="underline">Posta kutusu ekleyin</Link>.
            </>
          ) : (
            "Size açılmış bir posta kutusu yok. Firma yöneticinizden erişim isteyin."
          )}
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          {onlyAwaiting ? "Yanıt bekleyen konuşma yok." : "Henüz mail yok. İlk senkron birkaç dakika sürebilir."}
        </div>
      ) : (
        <ul className="divide-y rounded-lg border">
          {list.map((t) => {
            const l = lastBy.get(t.id);
            const who = l ? (l.direction === "outbound" ? "Siz" : l.fromName || l.fromAddress) : "";
            return (
              <li key={t.id}>
                <Link href={`/gelen-kutusu/${t.id}`} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 px-4 py-3 hover:bg-accent/60">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={cn("truncate text-sm", t.awaitingReply && "font-semibold")}>{who}</span>
                    {t.messageCount > 1 && <span className="text-xs text-muted-foreground">({t.messageCount})</span>}
                    {t.awaitingReply && <Badge tone="warning">Yanıt bekliyor</Badge>}
                  </div>
                  <span className="text-xs text-muted-foreground">{shortDate(t.lastMessageAt, now)}</span>
                  <div className="col-span-2 min-w-0 truncate text-sm">
                    <span className={cn(t.awaitingReply && "font-medium")}>{t.subject || "(konu yok)"}</span>
                    {l?.snippet && <span className="text-muted-foreground"> — {l.snippet}</span>}
                  </div>
                  {boxes.length > 1 && <div className="col-span-2 text-xs text-muted-foreground">{boxBy.get(t.mailboxId)}</div>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {(page > 1 || hasNext) && (
        <div className="flex justify-between text-sm">
          {page > 1 ? <Link href={`/gelen-kutusu${qs({ sayfa: String(page - 1) })}`} className="underline">← Önceki</Link> : <span />}
          {hasNext && <Link href={`/gelen-kutusu${qs({ sayfa: String(page + 1) })}`} className="underline">Sonraki →</Link>}
        </div>
      )}
    </div>
  );
}
