"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, companies, eq, opportunities } from "@ai-panel/db";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { fromInputDate } from "@/lib/format";
import { isUuid, optStr, parseAmount, str } from "@/lib/ids";
import { validMember } from "@/lib/records";
import { requirePermission, requireTenant } from "@/lib/session";
import { isStage, type Stage } from "@/lib/stages";

export type FormResult = { status: "idle" } | { status: "ok"; message?: string } | { status: "error"; message: string };

async function editor() {
  await requirePermission("opportunities.edit");
  return requireTenant();
}

async function own(tenantId: string, id: string) {
  if (!isUuid(id)) return null;
  return db().query.opportunities.findFirst({ where: and(eq(opportunities.id, id), eq(opportunities.tenantId, tenantId)) });
}

async function companyOf(tenantId: string, v: string) {
  if (!isUuid(v)) return null;
  const c = await db().query.companies.findFirst({ where: and(eq(companies.id, v), eq(companies.tenantId, tenantId)), columns: { id: true } });
  return c?.id ?? null;
}

function refresh(id?: string) {
  revalidatePath("/firsatlar");
  revalidatePath("/bugun");
  if (id) revalidatePath(`/firsatlar/${id}`);
}

export async function moveStageAction(id: string, stage: string): Promise<{ ok: boolean; message?: string }> {
  const user = await editor();
  if (!isStage(stage)) return { ok: false, message: "Geçersiz aşama" };
  const o = await own(user.tenantId, id);
  if (!o) return { ok: false, message: "Fırsat bulunamadı" };
  if (o.stage === stage) return { ok: true };
  await db()
    .update(opportunities)
    .set({ stage: stage as Stage, lastActivityAt: new Date() })
    .where(eq(opportunities.id, id));
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "opportunity.stage", entityType: "opportunity", entityId: id, data: { from: o.stage, to: stage } });
  refresh(id);
  return { ok: true };
}

export async function createOpportunityAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const user = await editor();
  const title = str(fd, "title").slice(0, 200);
  if (!title) return { status: "error", message: "Başlık gerekli." };
  const [o] = await db()
    .insert(opportunities)
    .values({
      tenantId: user.tenantId,
      title,
      amount: parseAmount(str(fd, "amount")),
      companyId: await companyOf(user.tenantId, str(fd, "companyId")),
      ownerId: (await validMember(user.tenantId, str(fd, "ownerId") || null)) ?? user.id,
      lastActivityAt: new Date(),
      source: "manual",
    })
    .returning({ id: opportunities.id });
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "opportunity.create", entityType: "opportunity", entityId: o!.id });
  refresh();
  redirect(`/firsatlar/${o!.id}`);
}

export async function updateOpportunityAction(id: string, _: FormResult, fd: FormData): Promise<FormResult> {
  const user = await editor();
  const o = await own(user.tenantId, id);
  if (!o) return { status: "error", message: "Fırsat bulunamadı." };
  const title = str(fd, "title").slice(0, 200);
  if (!title) return { status: "error", message: "Başlık gerekli." };
  const stage = str(fd, "stage");
  const currency = ["TRY", "USD", "EUR"].includes(str(fd, "currency")) ? str(fd, "currency") : "TRY";
  const next = isStage(stage) ? stage : o.stage;
  await db()
    .update(opportunities)
    .set({
      title,
      stage: next,
      amount: parseAmount(str(fd, "amount")),
      currency,
      companyId: str(fd, "companyId") ? await companyOf(user.tenantId, str(fd, "companyId")) : null,
      ownerId: await validMember(user.tenantId, str(fd, "ownerId") || null),
      expectedCloseAt: fromInputDate(str(fd, "expectedCloseAt")),
      notes: optStr(fd, "notes", 4000),
      lostReason: next === "lost" ? optStr(fd, "lostReason", 300) : null,
      ...(next !== o.stage ? { lastActivityAt: new Date() } : {}),
    })
    .where(eq(opportunities.id, id));
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "opportunity.update", entityType: "opportunity", entityId: id, data: next !== o.stage ? { from: o.stage, to: next } : {} });
  refresh(id);
  return { status: "ok", message: "Kaydedildi." };
}

export async function deleteOpportunityAction(id: string) {
  const user = await editor();
  await db().delete(opportunities).where(and(eq(opportunities.id, id), eq(opportunities.tenantId, user.tenantId)));
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "opportunity.delete", entityType: "opportunity", entityId: id });
  refresh();
  redirect("/firsatlar");
}
