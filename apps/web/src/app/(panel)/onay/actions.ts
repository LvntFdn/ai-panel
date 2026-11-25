"use server";

import { revalidatePath } from "next/cache";
import { isCategory } from "@ai-panel/ai/categories";
import type { ReviewProposal } from "@ai-panel/ai/review";
import { aiResults, and, companies, contacts, eq, messages, opportunities, reviewItems, sql, tasks, threads } from "@ai-panel/db";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { daysFromNow, fromInputDate } from "@/lib/format";
import { optStr, parseAmount, str } from "@/lib/ids";
import { can } from "@/lib/permissions";
import { threadForUser, validMember } from "@/lib/records";
import { requirePermission, requireTenant } from "@/lib/session";

export type ReviewResult = { status: "ok"; message: string } | { status: "error"; message: string };

async function load(id: string) {
  await requirePermission("review.act");
  const user = await requireTenant();
  const item = await db().query.reviewItems.findFirst({ where: and(eq(reviewItems.id, id), eq(reviewItems.tenantId, user.tenantId)) });
  if (!item) throw new Error("Öneri bulunamadı");
  const thread = item.threadId ? await threadForUser(user, item.threadId) : null;
  if (item.threadId && !thread) throw new Error("Öneri bulunamadı");
  return { user, item, thread };
}

function refresh() {
  revalidatePath("/onay");
  revalidatePath("/bugun");
  revalidatePath("/gelen-kutusu");
  revalidatePath("/musteriler");
  revalidatePath("/firsatlar");
  revalidatePath("/gorevler");
}

const on = (fd: FormData, k: string) => fd.get(k) === "on";

export async function approveReviewAction(id: string, fd: FormData): Promise<ReviewResult> {
  const { user, item, thread } = await load(id);
  if (item.status !== "pending") return { status: "error", message: "Bu öneri zaten işlenmiş." };
  const p = item.proposal as unknown as ReviewProposal;
  const t = user.tenantId;

  // ---- Formdan gelen (düzeltilmiş) değerler
  const category = str(fd, "category");
  const priority = str(fd, "priority");
  const final = {
    category: isCategory(category) ? category : p.classification.category,
    priority: priority === "urgent" || priority === "low" || priority === "normal" ? priority : (p.classification.priority as "low" | "normal" | "urgent"),
    company: on(fd, "company.create") ? { name: str(fd, "company.name").slice(0, 160), domain: optStr(fd, "company.domain", 120)?.toLowerCase() ?? null } : null,
    contact: on(fd, "contact.create") ? { name: optStr(fd, "contact.name", 120), email: str(fd, "contact.email").toLowerCase(), phone: optStr(fd, "contact.phone", 40) } : null,
    opportunity: on(fd, "opportunity.create") && can(user.role, "opportunities.edit") ? { title: str(fd, "opportunity.title").slice(0, 200), amount: parseAmount(str(fd, "opportunity.amount")) } : null,
    linkOpportunity: on(fd, "opportunity.link") && p.opportunity?.existingId ? p.opportunity.existingId : null,
    task: on(fd, "task.create") && can(user.role, "tasks.edit") ? { title: str(fd, "task.title").slice(0, 200), dueAt: fromInputDate(str(fd, "task.dueAt")) } : null,
    assignee: await validMember(t, str(fd, "assignee") || null),
  };
  if (final.company && !final.company.name) return { status: "error", message: "Firma adı boş olamaz." };
  if (final.contact && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(final.contact.email)) return { status: "error", message: "Kişi e-postası geçersiz." };
  if (final.opportunity && !final.opportunity.title) return { status: "error", message: "Fırsat başlığı boş olamaz." };
  if (final.task && !final.task.title) return { status: "error", message: "Görev başlığı boş olamaz." };

  // Öneriden farklı mı? (kalite ölçümü: düzeltilen öneri oranı)
  const corrected =
    final.category !== p.classification.category ||
    final.priority !== p.classification.priority ||
    (!!p.company && !p.company.existingId && (!final.company || final.company.name !== (p.company.name ?? ""))) ||
    (!!p.contact && !p.contact.existingId && !final.contact) ||
    (!!p.opportunity && !p.opportunity.existingId && (!final.opportunity || final.opportunity.title !== p.opportunity.title)) ||
    (!!p.task && (!final.task || final.task.title !== p.task.title));

  const created: Record<string, string> = {};
  await db().transaction(async (tx) => {
    // Firma: aynı alan adı bu arada eklenmişse onu kullan
    let companyId = p.company?.existingId ?? thread?.companyId ?? null;
    if (final.company && !companyId) {
      if (final.company.domain) {
        const ex = await tx.query.companies.findFirst({ where: and(eq(companies.tenantId, t), eq(companies.domain, final.company.domain)), columns: { id: true } });
        if (ex) companyId = ex.id;
      }
      if (!companyId) {
        const [c] = await tx.insert(companies).values({ tenantId: t, name: final.company.name, domain: final.company.domain, source: "ai" }).returning({ id: companies.id });
        companyId = c!.id;
        created.company = c!.id;
      }
    }

    let contactId = p.contact?.existingId ?? thread?.contactId ?? null;
    if (final.contact) {
      const ex = await tx.query.contacts.findFirst({ where: and(eq(contacts.tenantId, t), eq(contacts.email, final.contact.email)), columns: { id: true, companyId: true } });
      if (ex) {
        contactId = ex.id;
        if (!ex.companyId && companyId) await tx.update(contacts).set({ companyId }).where(eq(contacts.id, ex.id));
      } else {
        const [c] = await tx
          .insert(contacts)
          .values({ tenantId: t, companyId, name: final.contact.name, email: final.contact.email, phone: final.contact.phone, source: "ai" })
          .returning({ id: contacts.id });
        contactId = c!.id;
        created.contact = c!.id;
      }
    }

    if (thread) {
      await tx
        .update(threads)
        .set({
          companyId: thread.companyId ?? companyId,
          contactId: thread.contactId ?? contactId,
          aiCategory: final.category,
          aiPriority: final.priority,
          ...(final.assignee ? { assignedTo: final.assignee } : {}),
        })
        .where(eq(threads.id, thread.id));
      // Aynı göndericinin diğer eşleşmemiş konuşmaları da bu kişiye bağlansın
      if (contactId && p.sender.email) {
        await tx.execute(sql`
          UPDATE threads SET contact_id = ${contactId}, company_id = coalesce(company_id, ${companyId})
          WHERE tenant_id = ${t} AND contact_id IS NULL AND id IN (SELECT thread_id FROM messages WHERE tenant_id = ${t} AND from_address = ${p.sender.email})`);
      }
    }
    if (item.aiResultId && (final.category !== p.classification.category || final.priority !== p.classification.priority)) {
      await tx.update(aiResults).set({ category: final.category, priority: final.priority }).where(eq(aiResults.id, item.aiResultId));
    }

    let opportunityId = final.linkOpportunity;
    if (opportunityId) {
      await tx
        .update(opportunities)
        .set({ threadId: sql`coalesce(${opportunities.threadId}, ${thread?.id ?? null}::uuid)`, lastActivityAt: thread?.lastMessageAt ?? new Date() })
        .where(and(eq(opportunities.id, opportunityId), eq(opportunities.tenantId, t)));
    } else if (final.opportunity) {
      // Yanıt zaten gönderildiyse doğrudan "Teklif gönderildi"
      let replied = false;
      if (thread && item.messageId) {
        const msg = await tx.query.messages.findFirst({ where: eq(messages.id, item.messageId), columns: { sentAt: true } });
        const [r] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(messages)
          .where(and(eq(messages.threadId, thread.id), eq(messages.direction, "outbound"), sql`${messages.sentAt} > ${(msg?.sentAt ?? new Date(0)).toISOString()}::timestamptz`));
        replied = (r?.n ?? 0) > 0;
      }
      const [o] = await tx
        .insert(opportunities)
        .values({
          tenantId: t,
          title: final.opportunity.title,
          amount: final.opportunity.amount,
          stage: replied ? "quote_sent" : "new",
          companyId,
          contactId,
          threadId: thread?.id ?? null,
          ownerId: final.assignee ?? thread?.assignedTo ?? user.id,
          products: p.opportunity?.products ?? [],
          lastActivityAt: thread?.lastMessageAt ?? new Date(),
          source: "ai",
        })
        .returning({ id: opportunities.id });
      opportunityId = o!.id;
      created.opportunity = o!.id;
    }

    if (final.task) {
      const [k] = await tx
        .insert(tasks)
        .values({
          tenantId: t,
          title: final.task.title,
          dueAt: final.task.dueAt ?? daysFromNow(p.task?.dueInDays ?? 1),
          assignedTo: final.assignee ?? thread?.assignedTo ?? user.id,
          createdBy: user.id,
          threadId: thread?.id ?? null,
          opportunityId,
          companyId,
          contactId,
          source: "ai",
        })
        .returning({ id: tasks.id });
      created.task = k!.id;
    }

    await tx
      .update(reviewItems)
      .set({
        status: corrected ? "corrected" : "approved",
        correction: corrected ? (final as unknown as Record<string, unknown>) : null,
        reviewedBy: user.id,
        reviewedAt: new Date(),
      })
      .where(eq(reviewItems.id, item.id));
  });

  await audit({ tenantId: t, actorId: user.id, action: corrected ? "review.correct" : "review.approve", entityType: "review_item", entityId: item.id, data: { kind: item.kind, created } });
  refresh();
  const parts = [created.company && "firma", created.contact && "kişi", created.opportunity && "fırsat", created.task && "görev"].filter(Boolean);
  return { status: "ok", message: parts.length ? `Onaylandı: ${parts.join(", ")} oluşturuldu.` : "Onaylandı." };
}

export async function rejectReviewAction(id: string, fd: FormData): Promise<ReviewResult> {
  const { user, item } = await load(id);
  if (item.status !== "pending") return { status: "error", message: "Bu öneri zaten işlenmiş." };
  const reason = optStr(fd, "reason", 300);
  await db()
    .update(reviewItems)
    .set({ status: "rejected", reviewedBy: user.id, reviewedAt: new Date(), correction: reason ? { reason } : null })
    .where(eq(reviewItems.id, item.id));
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "review.reject", entityType: "review_item", entityId: item.id, data: { kind: item.kind, reason } });
  refresh();
  return { status: "ok", message: "Reddedildi." };
}
