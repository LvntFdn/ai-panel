import Link from "next/link";
import { notFound } from "next/navigation";
import { CATEGORIES, PRIORITY_LABELS } from "@ai-panel/ai/categories";
import type { Classification } from "@ai-panel/ai/schema";
import { aiResults, and, asc, companies, contacts, eq, mailboxes, messages, opportunities, reviewItems, tasks, users } from "@ai-panel/db";
import { CategoryBadge, PriorityBadge } from "@/components/ai-badges";
import { Notice, Section } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { inputClass } from "@/components/ui/button";
import { db } from "@/lib/db";
import { amount, dateTime, inputDate } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { can } from "@/lib/permissions";
import { tenantMembers, threadForUser } from "@/lib/records";
import { requirePermission, requireTenant } from "@/lib/session";
import { getSettings, labeler } from "@/lib/tenant";
import { cn } from "@/lib/utils";
import { STAGE_LABELS } from "@/lib/stages";
import {
  assignThreadAction,
  createOpportunityFromThreadAction,
  createTaskFromThreadAction,
  markAnsweredAction,
  setCategoryAction,
  setClosedAction,
} from "../actions";

export default async function ThreadPage({ params }: { params: Promise<{ threadId: string }> }) {
  await requirePermission("inbox.view");
  const user = await requireTenant();
  const { threadId } = await params;
  if (!isUuid(threadId)) notFound();
  const thread = await threadForUser(user, threadId);
  if (!thread) notFound();

  const [box, msgs, results, members, company, contact, opps, threadTasks, review, label, s] = await Promise.all([
    db().query.mailboxes.findFirst({ where: eq(mailboxes.id, thread.mailboxId), columns: { email: true, displayName: true } }),
    db().select().from(messages).where(eq(messages.threadId, thread.id)).orderBy(asc(messages.sentAt)),
    db().select().from(aiResults).where(eq(aiResults.threadId, thread.id)),
    tenantMembers(user.tenantId),
    thread.companyId ? db().query.companies.findFirst({ where: eq(companies.id, thread.companyId) }) : null,
    thread.contactId ? db().query.contacts.findFirst({ where: eq(contacts.id, thread.contactId) }) : null,
    db().select().from(opportunities).where(and(eq(opportunities.tenantId, user.tenantId), eq(opportunities.threadId, thread.id))),
    db()
      .select({ id: tasks.id, title: tasks.title, status: tasks.status, dueAt: tasks.dueAt, assignee: users.name })
      .from(tasks)
      .leftJoin(users, eq(users.id, tasks.assignedTo))
      .where(and(eq(tasks.tenantId, user.tenantId), eq(tasks.threadId, thread.id))),
    db().query.reviewItems.findFirst({ where: and(eq(reviewItems.threadId, thread.id), eq(reviewItems.status, "pending")), columns: { id: true, kind: true } }),
    labeler(user.tenantId),
    getSettings(user.tenantId),
  ]);

  const resultBy = new Map(results.map((r) => [r.messageId, r]));
  const lastInbound = [...msgs].reverse().find((m) => m.direction === "inbound");
  const main = lastInbound ? resultBy.get(lastInbound.id) : undefined;
  const ex = main?.source === "llm" && main.confidence !== 0 ? (main.extracted as Partial<Classification>) : null;
  const pendingAi = lastInbound && (lastInbound.aiStatus === "pending" || lastInbound.aiStatus === "deferred");

  return (
    <div className="max-w-6xl space-y-4">
      <Link href="/gelen-kutusu" className="text-sm text-muted-foreground hover:underline">
        ← Gelen kutusu
      </Link>
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{thread.subject || "(konu yok)"}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{box?.displayName || box?.email}</span>
          <span>·</span>
          <span>{thread.messageCount} mail</span>
          <PriorityBadge priority={thread.aiPriority} />
          <CategoryBadge category={thread.aiCategory} label={label(thread.aiCategory)} />
          {thread.awaitingReply && <Badge tone="warning">Yanıt bekliyor</Badge>}
          {thread.isClosed && <Badge>Kapalı</Badge>}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <ol className="min-w-0 space-y-3">
          {msgs.map((m) => {
            const r = resultBy.get(m.id);
            return (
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
                {r?.summary && m.direction === "inbound" && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-muted/50 px-3 py-1.5 text-xs">
                    <CategoryBadge category={r.category} label={label(r.category)} />
                    <span className="text-muted-foreground">{r.summary}</span>
                  </div>
                )}
                <div className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed">
                  {m.bodyPurgedAt ? <span className="text-muted-foreground">(Saklama süresi dolduğu için gövde silindi.)</span> : m.textBody || "(boş)"}
                </div>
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
            );
          })}
        </ol>

        <aside className="space-y-5">
          {review && (
            <Notice tone="info">
              Bu konuşma için onay bekleyen bir AI önerisi var.{" "}
              <Link href={`/onay#${review.id}`} className="font-medium underline">
                Onay kuyruğunda aç
              </Link>
            </Notice>
          )}

          <Section title="AI özeti">
            <div className="space-y-3 rounded-lg border p-4 text-sm">
              {pendingAi ? (
                <p className="text-muted-foreground">{lastInbound?.aiError || "AI işlemesi sırada."}</p>
              ) : main ? (
                <>
                  <p>{main.summary || (main.confidence === 0 ? "AI bu maili sınıflandıramadı; kategoriyi aşağıdan seçin." : "—")}</p>
                  {ex && (
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                      {ex.customer_name && (
                        <>
                          <dt className="text-muted-foreground">Müşteri</dt>
                          <dd>{ex.customer_name}</dd>
                        </>
                      )}
                      {ex.company_name && (
                        <>
                          <dt className="text-muted-foreground">Firma</dt>
                          <dd>{ex.company_name}</dd>
                        </>
                      )}
                      {!!ex.order_refs?.length && (
                        <>
                          <dt className="text-muted-foreground">Sipariş no</dt>
                          <dd>{ex.order_refs.join(", ")}</dd>
                        </>
                      )}
                      {ex.requested_action && (
                        <>
                          <dt className="text-muted-foreground">İstenen</dt>
                          <dd>{ex.requested_action}</dd>
                        </>
                      )}
                      {ex.suggested_task && (
                        <>
                          <dt className="text-muted-foreground">Önerilen</dt>
                          <dd className="font-medium">{ex.suggested_task}</dd>
                        </>
                      )}
                    </dl>
                  )}
                  {!!ex?.products?.length && (
                    <table className="w-full text-xs">
                      <thead className="text-left text-muted-foreground">
                        <tr>
                          <th className="font-normal">Ürün</th>
                          <th className="font-normal">Adet</th>
                          <th className="font-normal">Beden</th>
                          <th className="font-normal">Renk</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ex.products.map((p, i) => (
                          <tr key={i} className="border-t">
                            <td className="py-1">{p.name}</td>
                            <td>{p.quantity ?? "—"}</td>
                            <td>{p.size ?? "—"}</td>
                            <td>{p.color ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {main.source === "prefilter" ? "Ön filtre (AI'a gönderilmedi)" : `Güven %${Math.round((main.confidence ?? 0) * 100)} · ${main.model ?? ""}`}
                  </p>
                </>
              ) : (
                <p className="text-muted-foreground">Bu konuşmada müşteriden gelen mail yok.</p>
              )}
              <form action={setCategoryAction.bind(null, thread.id)} className="flex flex-wrap gap-2 border-t pt-3">
                <select name="category" defaultValue={thread.aiCategory ?? "other"} className={cn(inputClass, "w-auto flex-1 py-1.5")} aria-label="Kategori">
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {label(c)}
                    </option>
                  ))}
                </select>
                <select name="priority" defaultValue={thread.aiPriority ?? "normal"} className={cn(inputClass, "w-auto py-1.5")} aria-label="Öncelik">
                  {(["low", "normal", "urgent"] as const).map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </select>
                <SubmitButton size="sm" variant="secondary">
                  Düzelt
                </SubmitButton>
              </form>
            </div>
          </Section>

          <Section title="Durum">
            <div className="space-y-3 rounded-lg border p-4">
              <form action={assignThreadAction.bind(null, thread.id)} className="flex gap-2">
                <select name="userId" defaultValue={thread.assignedTo ?? ""} className={cn(inputClass, "py-1.5")} aria-label="Atanan">
                  <option value="">Atanmamış</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <SubmitButton size="sm" variant="secondary">
                  Ata
                </SubmitButton>
              </form>
              <div className="flex flex-wrap gap-2">
                {thread.awaitingReply && (
                  <form action={markAnsweredAction.bind(null, thread.id)}>
                    <SubmitButton size="sm" variant="secondary" pendingText="…">
                      Yanıtlandı say
                    </SubmitButton>
                  </form>
                )}
                <form action={setClosedAction.bind(null, thread.id, !thread.isClosed)}>
                  <SubmitButton size="sm" variant="ghost" pendingText="…">
                    {thread.isClosed ? "Yeniden aç" : "Kapat"}
                  </SubmitButton>
                </form>
              </div>
              <p className="text-xs text-muted-foreground">Yanıtı kendi mail programınızdan gönderin; Gönderilmişler'de görününce durum kendiliğinden güncellenir.</p>
            </div>
          </Section>

          <Section title="Müşteri">
            <div className="rounded-lg border p-4 text-sm">
              {company || contact ? (
                <div className="space-y-1">
                  {company && (
                    <Link href={`/musteriler/${company.id}`} className="block font-medium hover:underline">
                      {company.name}
                    </Link>
                  )}
                  {contact && (
                    <Link href={`/musteriler/kisi/${contact.id}`} className="block hover:underline">
                      {contact.name || contact.email} <span className="text-muted-foreground">· {contact.email}</span>
                    </Link>
                  )}
                </div>
              ) : (
                <p className="text-muted-foreground">Kayıtlı müşteriyle eşleşmedi. {review ? "Onay kuyruğundaki öneriyle eklenebilir." : ""}</p>
              )}
            </div>
          </Section>

          {can(user.role, "opportunities.view") && (
            <Section title="Fırsatlar">
              <div className="space-y-3 rounded-lg border p-4 text-sm">
                {opps.map((o) => (
                  <Link key={o.id} href={`/firsatlar/${o.id}`} className="block hover:underline">
                    <span className="font-medium">{o.title}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {STAGE_LABELS[o.stage]}
                      {o.amount ? ` · ${amount(o.amount, o.currency)}` : ""}
                    </span>
                  </Link>
                ))}
                {!opps.length && can(user.role, "opportunities.edit") && (
                  <details>
                    <summary className="cursor-pointer text-muted-foreground">+ Fırsat oluştur</summary>
                    <form action={createOpportunityFromThreadAction.bind(null, thread.id)} className="mt-2 space-y-2">
                      <input name="title" defaultValue={thread.subject ?? ""} className={inputClass} placeholder="Başlık" />
                      <input name="amount" className={inputClass} placeholder="Tutar (₺, isteğe bağlı)" inputMode="decimal" />
                      <SubmitButton size="sm">Oluştur</SubmitButton>
                    </form>
                  </details>
                )}
                {!opps.length && !can(user.role, "opportunities.edit") && <p className="text-muted-foreground">Bağlı fırsat yok.</p>}
              </div>
            </Section>
          )}

          <Section title="Görevler">
            <div className="space-y-2 rounded-lg border p-4 text-sm">
              {threadTasks.map((t) => (
                <div key={t.id} className={cn("flex justify-between gap-2", t.status !== "open" && "text-muted-foreground line-through")}>
                  <span>{t.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{t.assignee}</span>
                </div>
              ))}
              {can(user.role, "tasks.edit") && (
                <form action={createTaskFromThreadAction.bind(null, thread.id)} className="space-y-2 border-t pt-3">
                  <input name="title" defaultValue={ex?.suggested_task ?? ""} placeholder="Yeni görev" className={inputClass} required />
                  <div className="flex gap-2">
                    <input name="dueAt" type="date" defaultValue={inputDate(new Date(Date.now() + 86_400_000))} className={cn(inputClass, "py-1.5")} aria-label="Son tarih" />
                    <select name="assignedTo" defaultValue={thread.assignedTo ?? user.id} className={cn(inputClass, "py-1.5")} aria-label="Atanan">
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <SubmitButton size="sm" variant="secondary">
                    Görev ekle
                  </SubmitButton>
                </form>
              )}
            </div>
          </Section>
          <p className="text-xs text-muted-foreground">Yanıt eşiği: {s.replyThresholdHours} saat.</p>
        </aside>
      </div>
    </div>
  );
}
