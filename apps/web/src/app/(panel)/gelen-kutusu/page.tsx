import Link from "next/link";
import { CATEGORIES } from "@ai-panel/ai/categories";
import { and, desc, eq, ilike, inArray, isNull, mailboxes, messages, or, sql, threads, users } from "@ai-panel/db";
import { AutoRefresh } from "@/components/auto-refresh";
import { CategoryBadge, PriorityBadge } from "@/components/ai-badges";
import { Badge } from "@/components/ui/badge";
import { inputClass } from "@/components/ui/button";
import { db } from "@/lib/db";
import { shortDate } from "@/lib/format";
import { accessibleMailboxIds } from "@/lib/mailbox-access";
import { can } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/session";
import { getSettings, labeler } from "@/lib/tenant";
import { cn } from "@/lib/utils";

export const metadata = { title: "Gelen kutusu · AI Operasyon Paneli" };

const PAGE_SIZE = 50;

type SP = { filtre?: string; kutu?: string; sayfa?: string; kategori?: string; oncelik?: string; q?: string };

const FILTERS: { key: string | undefined; label: string }[] = [
  { key: undefined, label: "Açık" },
  { key: "yanit-bekleyen", label: "Yanıt bekleyen" },
  { key: "yanitsiz", label: "Eşiği aşan" },
  { key: "bana", label: "Bana atanan" },
  { key: "atanmamis", label: "Atanmamış" },
  { key: "kapali", label: "Kapalı" },
  { key: "tumu", label: "Tümü" },
];

export default async function InboxPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePermission("inbox.view");
  const user = await requireTenant();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.sayfa) || 1);
  const [s, label] = await Promise.all([getSettings(user.tenantId), labeler(user.tenantId)]);

  const allowed = await accessibleMailboxIds(user);
  const boxes = allowed.length
    ? await db().select({ id: mailboxes.id, email: mailboxes.email, displayName: mailboxes.displayName }).from(mailboxes).where(inArray(mailboxes.id, allowed))
    : [];
  const boxIds = sp.kutu && allowed.includes(sp.kutu) ? [sp.kutu] : allowed;
  const category = sp.kategori && (CATEGORIES as readonly string[]).includes(sp.kategori) ? sp.kategori : undefined;
  const q = sp.q?.trim().slice(0, 100);
  const cutoff = new Date(Date.now() - s.replyThresholdHours * 3_600_000).toISOString();

  const where = and(
    eq(threads.tenantId, user.tenantId),
    boxIds.length ? inArray(threads.mailboxId, boxIds) : sql`false`,
    sp.filtre === "kapali" ? eq(threads.isClosed, true) : sp.filtre === "tumu" ? undefined : eq(threads.isClosed, false),
    sp.filtre === "yanit-bekleyen" ? eq(threads.awaitingReply, true) : undefined,
    sp.filtre === "yanitsiz" ? and(eq(threads.awaitingReply, true), sql`${threads.lastMessageAt} < ${cutoff}::timestamptz`) : undefined,
    sp.filtre === "bana" ? eq(threads.assignedTo, user.id) : undefined,
    sp.filtre === "atanmamis" ? isNull(threads.assignedTo) : undefined,
    category ? eq(threads.aiCategory, category) : undefined,
    sp.oncelik === "acil" ? eq(threads.aiPriority, "urgent") : undefined,
    q
      ? or(
          ilike(threads.subject, `%${q}%`),
          sql`array_to_string(${threads.participants}, ' ') ILIKE ${`%${q}%`}`,
          sql`EXISTS (SELECT 1 FROM messages mm WHERE mm.thread_id = "threads"."id" AND (mm.from_name ILIKE ${`%${q}%`} OR mm.snippet ILIKE ${`%${q}%`}))`,
        )
      : undefined,
  );

  const [rows, [{ total } = { total: 0 }]] = await Promise.all([
    db()
      .select({ t: threads, assignee: users.name })
      .from(threads)
      .leftJoin(users, eq(users.id, threads.assignedTo))
      .where(where)
      .orderBy(desc(threads.lastMessageAt))
      .limit(PAGE_SIZE + 1)
      .offset((page - 1) * PAGE_SIZE),
    db().select({ total: sql<number>`count(*)::int` }).from(threads).where(where),
  ]);
  const hasNext = rows.length > PAGE_SIZE;
  const list = rows.slice(0, PAGE_SIZE);

  const last = list.length
    ? await db()
        .selectDistinctOn([messages.threadId], {
          threadId: messages.threadId,
          fromName: messages.fromName,
          fromAddress: messages.fromAddress,
          direction: messages.direction,
          snippet: messages.snippet,
          aiStatus: messages.aiStatus,
        })
        .from(messages)
        .where(inArray(messages.threadId, list.map((r) => r.t.id)))
        .orderBy(messages.threadId, desc(messages.sentAt))
    : [];
  const lastBy = new Map(last.map((l) => [l.threadId, l]));
  const boxBy = new Map(boxes.map((b) => [b.id, b.displayName || b.email]));

  const qs = (o: Partial<SP>) => {
    const p = new URLSearchParams();
    const merged: SP = { filtre: sp.filtre, kutu: sp.kutu, kategori: sp.kategori, oncelik: sp.oncelik, q: sp.q, ...o };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const str = p.toString();
    return str ? `/gelen-kutusu?${str}` : "/gelen-kutusu";
  };
  const now = new Date();
  const chip = (active: boolean) => cn("rounded-md px-2.5 py-1.5", active ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent");

  return (
    <div className="max-w-6xl space-y-4">
      <AutoRefresh seconds={30} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Gelen kutusu</h1>
          <p className="mt-1 text-sm text-muted-foreground">{total.toLocaleString("tr-TR")} konuşma</p>
        </div>
        <form action="/gelen-kutusu" className="flex gap-2">
          {sp.filtre && <input type="hidden" name="filtre" value={sp.filtre} />}
          {sp.kutu && <input type="hidden" name="kutu" value={sp.kutu} />}
          {category && <input type="hidden" name="kategori" value={category} />}
          <input name="q" defaultValue={q} placeholder="Konu, kişi ya da içerik ara" className={cn(inputClass, "w-64")} />
        </form>
      </div>

      <div className="flex flex-wrap gap-1 text-sm">
        {FILTERS.map((f) => (
          <Link key={f.label} href={qs({ filtre: f.key, sayfa: undefined })} className={chip(sp.filtre === f.key)}>
            {f.label}
          </Link>
        ))}
        <span className="mx-1 self-center text-muted-foreground">·</span>
        <Link href={qs({ oncelik: sp.oncelik === "acil" ? undefined : "acil", sayfa: undefined })} className={chip(sp.oncelik === "acil")}>
          Acil
        </Link>
      </div>
      <div className="flex flex-wrap gap-1 text-xs">
        <Link href={qs({ kategori: undefined, sayfa: undefined })} className={chip(!category)}>
          Tüm kategoriler
        </Link>
        {CATEGORIES.filter((c) => !s.disabledCategories.includes(c)).map((c) => (
          <Link key={c} href={qs({ kategori: c, sayfa: undefined })} className={chip(category === c)}>
            {label(c)}
          </Link>
        ))}
      </div>
      {boxes.length > 1 && (
        <div className="flex flex-wrap gap-1 text-xs">
          {[{ id: undefined as string | undefined, label: "Tüm kutular" }, ...boxes.map((b) => ({ id: b.id, label: b.displayName || b.email }))].map((b) => (
            <Link key={b.id ?? "all"} href={qs({ kutu: b.id, sayfa: undefined })} className={chip(sp.kutu === b.id)}>
              {b.label}
            </Link>
          ))}
        </div>
      )}

      {allowed.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          {can(user.role, "settings.manage") ? (
            <>
              Henüz posta kutusu yok.{" "}
              <Link href="/ayarlar/posta-kutulari" className="underline">
                Posta kutusu ekleyin
              </Link>
              .
            </>
          ) : (
            "Size açılmış bir posta kutusu yok. Firma yöneticinizden erişim isteyin."
          )}
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          {q || category || sp.filtre ? "Bu filtreye uyan konuşma yok." : "Henüz mail yok. İlk senkron birkaç dakika sürebilir."}
        </div>
      ) : (
        <ul className="divide-y rounded-lg border">
          {list.map(({ t, assignee }) => {
            const l = lastBy.get(t.id);
            const who = l ? (l.direction === "outbound" ? "Siz" : l.fromName || l.fromAddress) : "";
            const overdue = t.awaitingReply && t.lastMessageAt && now.getTime() - t.lastMessageAt.getTime() > s.replyThresholdHours * 3_600_000;
            return (
              <li key={t.id}>
                <Link href={`/gelen-kutusu/${t.id}`} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 px-4 py-3 hover:bg-accent/60">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className={cn("truncate text-sm", t.awaitingReply && "font-semibold")}>{who}</span>
                    {t.messageCount > 1 && <span className="text-xs text-muted-foreground">({t.messageCount})</span>}
                    <PriorityBadge priority={t.aiPriority} />
                    <CategoryBadge category={t.aiCategory} label={label(t.aiCategory)} />
                    {!t.aiCategory && l?.aiStatus && l.direction === "inbound" && (l.aiStatus === "pending" || l.aiStatus === "deferred") && <Badge>AI bekliyor</Badge>}
                    {t.awaitingReply && <Badge tone={overdue ? "danger" : "warning"}>{overdue ? "Yanıtsız" : "Yanıt bekliyor"}</Badge>}
                  </div>
                  <span className="text-xs text-muted-foreground">{shortDate(t.lastMessageAt, now)}</span>
                  <div className="col-span-2 min-w-0 truncate text-sm">
                    <span className={cn(t.awaitingReply && "font-medium")}>{t.subject || "(konu yok)"}</span>
                    <span className="text-muted-foreground"> — {t.aiSummary || l?.snippet}</span>
                  </div>
                  <div className="col-span-2 flex gap-3 text-xs text-muted-foreground">
                    <span>{assignee ? `→ ${assignee}` : "Atanmamış"}</span>
                    {boxes.length > 1 && <span>{boxBy.get(t.mailboxId)}</span>}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {(page > 1 || hasNext) && (
        <div className="flex justify-between text-sm">
          {page > 1 ? (
            <Link href={qs({ sayfa: String(page - 1) })} className="underline">
              ← Önceki
            </Link>
          ) : (
            <span />
          )}
          {hasNext && (
            <Link href={qs({ sayfa: String(page + 1) })} className="underline">
              Sonraki →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
