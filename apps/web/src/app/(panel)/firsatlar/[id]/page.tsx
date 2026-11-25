import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, auditLog, companies, contacts, desc, eq, opportunities, tasks, users } from "@ai-panel/db";
import { ActionForm, Field } from "@/components/action-form";
import { PageHeader, Section } from "@/components/page-header";
import { ConfirmSubmit, SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { inputClass } from "@/components/ui/button";
import { db } from "@/lib/db";
import { amount, dateTime, dayDate, inputDate } from "@/lib/format";
import { isUuid } from "@/lib/ids";
import { can } from "@/lib/permissions";
import { tenantMembers, threadForUser } from "@/lib/records";
import { requirePermission, requireTenant } from "@/lib/session";
import { STAGE_LABELS, STAGES, isStage } from "@/lib/stages";
import { cn } from "@/lib/utils";
import { deleteOpportunityAction, updateOpportunityAction } from "../actions";

export default async function OpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("opportunities.view");
  const user = await requireTenant();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const o = await db().query.opportunities.findFirst({ where: and(eq(opportunities.id, id), eq(opportunities.tenantId, user.tenantId)) });
  if (!o) notFound();
  const editable = can(user.role, "opportunities.edit");

  const [company, contact, owner, thread, members, companyOptions, oppTasks, history] = await Promise.all([
    o.companyId ? db().query.companies.findFirst({ where: eq(companies.id, o.companyId), columns: { id: true, name: true } }) : null,
    o.contactId ? db().query.contacts.findFirst({ where: eq(contacts.id, o.contactId), columns: { id: true, name: true, email: true } }) : null,
    o.ownerId ? db().query.users.findFirst({ where: eq(users.id, o.ownerId), columns: { name: true } }) : null,
    o.threadId && can(user.role, "inbox.view") ? threadForUser(user, o.threadId) : null,
    editable ? tenantMembers(user.tenantId) : [],
    editable ? db().select({ id: companies.id, name: companies.name }).from(companies).where(eq(companies.tenantId, user.tenantId)).orderBy(asc(companies.name)) : [],
    db()
      .select({ id: tasks.id, title: tasks.title, status: tasks.status, dueAt: tasks.dueAt, assignee: users.name })
      .from(tasks)
      .leftJoin(users, eq(users.id, tasks.assignedTo))
      .where(and(eq(tasks.tenantId, user.tenantId), eq(tasks.opportunityId, o.id))),
    db()
      .select({ action: auditLog.action, data: auditLog.data, at: auditLog.createdAt, actor: users.name })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.actorId))
      .where(and(eq(auditLog.tenantId, user.tenantId), eq(auditLog.entityType, "opportunity"), eq(auditLog.entityId, o.id)))
      .orderBy(desc(auditLog.createdAt))
      .limit(20),
  ]);

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title={o.title} back={{ href: "/firsatlar", label: "Satış fırsatları" }}>
        <Badge tone={o.stage === "won" ? "success" : o.stage === "lost" ? "danger" : "info"}>{STAGE_LABELS[o.stage]}</Badge>
        {o.amount && <span className="text-lg font-semibold">{amount(o.amount, o.currency)}</span>}
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="space-y-6">
          {editable ? (
            <ActionForm action={updateOpportunityAction.bind(null, o.id)} className="rounded-lg border p-4">
              <Field label="Başlık">
                <input name="title" defaultValue={o.title} required className={inputClass} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Aşama">
                  <select name="stage" defaultValue={o.stage} className={inputClass}>
                    {STAGES.map((s) => (
                      <option key={s} value={s}>
                        {STAGE_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Tutar">
                  <input name="amount" defaultValue={o.amount ?? ""} inputMode="decimal" className={inputClass} />
                </Field>
                <Field label="Para birimi">
                  <select name="currency" defaultValue={o.currency} className={inputClass}>
                    <option value="TRY">₺ TRY</option>
                    <option value="USD">$ USD</option>
                    <option value="EUR">€ EUR</option>
                  </select>
                </Field>
                <Field label="Firma">
                  <select name="companyId" defaultValue={o.companyId ?? ""} className={inputClass}>
                    <option value="">—</option>
                    {companyOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Sorumlu">
                  <select name="ownerId" defaultValue={o.ownerId ?? ""} className={inputClass}>
                    <option value="">—</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Tahmini kapanış">
                  <input name="expectedCloseAt" type="date" defaultValue={inputDate(o.expectedCloseAt)} className={inputClass} />
                </Field>
              </div>
              <Field label="Kaybedilme nedeni" hint="Sadece aşama 'Kaybedildi' ise kaydedilir.">
                <input name="lostReason" defaultValue={o.lostReason ?? ""} className={inputClass} />
              </Field>
              <Field label="Notlar">
                <textarea name="notes" defaultValue={o.notes ?? ""} rows={4} className={inputClass} />
              </Field>
              <SubmitButton>Kaydet</SubmitButton>
            </ActionForm>
          ) : (
            <div className="space-y-2 rounded-lg border p-4 text-sm">
              <p>Sorumlu: {owner?.name ?? "—"}</p>
              <p>Tahmini kapanış: {dayDate(o.expectedCloseAt)}</p>
              {o.notes && <p className="whitespace-pre-line">{o.notes}</p>}
            </div>
          )}

          {!!o.products.length && (
            <Section title="Ürünler (AI'ın çıkardığı)">
              <table className="w-full rounded-lg border text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="px-3 py-2 font-normal">Ürün</th>
                    <th className="font-normal">Adet</th>
                    <th className="font-normal">Beden</th>
                    <th className="font-normal">Renk</th>
                  </tr>
                </thead>
                <tbody>
                  {o.products.map((p, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td className="px-3 py-2">{p.name}</td>
                      <td>{p.quantity ?? "—"}</td>
                      <td>{p.size ?? "—"}</td>
                      <td>{p.color ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}

          <Section title="Geçmiş">
            <ul className="space-y-1 text-xs text-muted-foreground">
              {history.map((h, i) => {
                const d = h.data as { from?: string; to?: string; reason?: string };
                const stage = d.to && isStage(d.to) ? ` → ${STAGE_LABELS[d.to]}` : "";
                const who = h.actor ?? (h.action === "opportunity.auto_stage" ? "Sistem" : "—");
                const what =
                  h.action === "opportunity.auto_stage"
                    ? `otomatik${stage} (${d.reason === "reply_sent" ? "yanıt gönderildi" : "müşteri yanıt verdi"})`
                    : h.action === "opportunity.create"
                      ? "oluşturdu"
                      : `güncelledi${stage}`;
                return (
                  <li key={i}>
                    {dateTime(h.at)} · {who} {what}
                  </li>
                );
              })}
              <li>
                {dateTime(o.createdAt)} · oluşturuldu{o.source === "ai" ? " (AI önerisinden)" : ""}
              </li>
            </ul>
          </Section>
        </div>

        <aside className="space-y-5 text-sm">
          <Section title="Bağlantılar">
            <div className="space-y-1.5 rounded-lg border p-4">
              {company ? (
                <Link href={`/musteriler/${company.id}`} className="block hover:underline">
                  🏢 {company.name}
                </Link>
              ) : (
                <p className="text-muted-foreground">Firma yok</p>
              )}
              {contact && (
                <Link href={`/musteriler/kisi/${contact.id}`} className="block hover:underline">
                  👤 {contact.name || contact.email}
                </Link>
              )}
              {thread && (
                <Link href={`/gelen-kutusu/${thread.id}`} className="block hover:underline">
                  ✉️ {thread.subject || "(konu yok)"}
                </Link>
              )}
            </div>
          </Section>
          <Section title="Görevler">
            {oppTasks.length ? (
              <ul className="divide-y rounded-lg border">
                {oppTasks.map((k) => (
                  <li key={k.id} className={cn("px-4 py-2", k.status !== "open" && "text-muted-foreground line-through")}>
                    {k.title}
                    <div className="text-xs text-muted-foreground">
                      {k.assignee} · {dayDate(k.dueAt)}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-lg border border-dashed px-4 py-3 text-muted-foreground">Görev yok.</p>
            )}
          </Section>
          {editable && (
            <form action={deleteOpportunityAction.bind(null, o.id)}>
              <ConfirmSubmit variant="ghost" size="sm" message="Bu fırsat silinsin mi? Geri alınamaz.">
                Fırsatı sil
              </ConfirmSubmit>
            </form>
          )}
        </aside>
      </div>
    </div>
  );
}
