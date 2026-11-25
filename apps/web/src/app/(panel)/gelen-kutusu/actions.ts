"use server";

import { revalidatePath } from "next/cache";
import { isCategory } from "@ai-panel/ai/categories";
import { aiResults, and, desc, eq, messages, opportunities, tasks, threads } from "@ai-panel/db";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { daysFromNow, fromInputDate } from "@/lib/format";
import { optStr, parseAmount, str } from "@/lib/ids";
import { can } from "@/lib/permissions";
import { threadForUser, validMember } from "@/lib/records";
import { requirePermission, requireTenant } from "@/lib/session";

async function ctx(threadId: string) {
  await requirePermission("inbox.view");
  const user = await requireTenant();
  const thread = await threadForUser(user, threadId);
  if (!thread) throw new Error("Konuşma bulunamadı");
  return { user, thread };
}

function done(threadId: string) {
  revalidatePath(`/gelen-kutusu/${threadId}`);
  revalidatePath("/gelen-kutusu");
  revalidatePath("/bugun");
}

export async function assignThreadAction(threadId: string, fd: FormData) {
  const { user, thread } = await ctx(threadId);
  const assignee = await validMember(user.tenantId, str(fd, "userId") || null);
  await db().update(threads).set({ assignedTo: assignee }).where(eq(threads.id, thread.id));
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "thread.assign", entityType: "thread", entityId: thread.id, data: { from: thread.assignedTo, to: assignee } });
  done(threadId);
}

export async function setClosedAction(threadId: string, closed: boolean) {
  const { user, thread } = await ctx(threadId);
  await db().update(threads).set({ isClosed: closed, ...(closed ? { awaitingReply: false } : {}) }).where(eq(threads.id, thread.id));
  await audit({ tenantId: user.tenantId, actorId: user.id, action: closed ? "thread.close" : "thread.reopen", entityType: "thread", entityId: thread.id });
  done(threadId);
}

/** Telefonla ya da başka kanaldan yanıtlandıysa "yanıt bekliyor"u kaldırır. */
export async function markAnsweredAction(threadId: string) {
  const { user, thread } = await ctx(threadId);
  await db().update(threads).set({ awaitingReply: false }).where(eq(threads.id, thread.id));
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "thread.mark_answered", entityType: "thread", entityId: thread.id });
  done(threadId);
}

/** AI kategorisini düzeltir (kalite ölçümü için audit'e düşer). */
export async function setCategoryAction(threadId: string, fd: FormData) {
  const { user, thread } = await ctx(threadId);
  const category = str(fd, "category");
  if (!isCategory(category)) throw new Error("Geçersiz kategori");
  const priority = str(fd, "priority");
  const pr = priority === "urgent" || priority === "low" || priority === "normal" ? priority : undefined;
  await db().update(threads).set({ aiCategory: category, ...(pr ? { aiPriority: pr } : {}) }).where(eq(threads.id, thread.id));
  // Son müşteri mailinin sonucunu da düzelt
  const [last] = await db()
    .select({ id: aiResults.id, category: aiResults.category })
    .from(aiResults)
    .innerJoin(messages, eq(messages.id, aiResults.messageId))
    .where(and(eq(aiResults.threadId, thread.id), eq(messages.direction, "inbound")))
    .orderBy(desc(messages.sentAt))
    .limit(1);
  if (last) await db().update(aiResults).set({ category, ...(pr ? { priority: pr } : {}) }).where(eq(aiResults.id, last.id));
  await audit({
    tenantId: user.tenantId,
    actorId: user.id,
    action: "ai.correct_category",
    entityType: "thread",
    entityId: thread.id,
    data: { from: thread.aiCategory, to: category, priorityFrom: thread.aiPriority, priorityTo: pr ?? thread.aiPriority },
  });
  done(threadId);
}

export async function createTaskFromThreadAction(threadId: string, fd: FormData) {
  const { user, thread } = await ctx(threadId);
  if (!can(user.role, "tasks.edit")) throw new Error("Yetkiniz yok");
  const title = str(fd, "title").slice(0, 200);
  if (!title) return;
  const [t] = await db()
    .insert(tasks)
    .values({
      tenantId: user.tenantId,
      title,
      dueAt: fromInputDate(str(fd, "dueAt")) ?? daysFromNow(1),
      assignedTo: (await validMember(user.tenantId, str(fd, "assignedTo") || null)) ?? user.id,
      createdBy: user.id,
      threadId: thread.id,
      companyId: thread.companyId,
      contactId: thread.contactId,
      source: "manual",
    })
    .returning({ id: tasks.id });
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "task.create", entityType: "task", entityId: t!.id, data: { threadId: thread.id } });
  done(threadId);
  revalidatePath("/gorevler");
}

export async function createOpportunityFromThreadAction(threadId: string, fd: FormData) {
  const { user, thread } = await ctx(threadId);
  if (!can(user.role, "opportunities.edit")) throw new Error("Yetkiniz yok");
  const title = str(fd, "title").slice(0, 200) || thread.subject || "Yeni fırsat";
  const hasOutbound = thread.lastDirection === "outbound";
  const [o] = await db()
    .insert(opportunities)
    .values({
      tenantId: user.tenantId,
      title,
      stage: hasOutbound ? "quote_sent" : "new",
      amount: parseAmount(str(fd, "amount")),
      companyId: thread.companyId,
      contactId: thread.contactId,
      threadId: thread.id,
      ownerId: thread.assignedTo ?? user.id,
      lastActivityAt: thread.lastMessageAt,
      notes: optStr(fd, "notes", 2000),
      source: "manual",
    })
    .returning({ id: opportunities.id });
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "opportunity.create", entityType: "opportunity", entityId: o!.id, data: { threadId: thread.id } });
  done(threadId);
  revalidatePath("/firsatlar");
}
