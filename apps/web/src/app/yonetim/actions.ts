"use server";

import { revalidatePath } from "next/cache";
import { eq, sql, tenants, users } from "@ai-panel/db";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { fromInputDate } from "@/lib/format";
import { isUuid, optStr, parseAmount, str } from "@/lib/ids";
import { triggerAiScan } from "@/lib/ops-queue";
import { requirePermission } from "@/lib/session";
import { createUserWithPassword, EMAIL_RE } from "@/lib/users";

export type FormResult = { status: "idle" } | { status: "ok"; message?: string; secret?: string } | { status: "error"; message: string };

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

export async function createTenantAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const admin = await requirePermission("admin.access");
  const name = str(fd, "name").slice(0, 160);
  const slug = str(fd, "slug").toLowerCase();
  const email = str(fd, "adminEmail").toLowerCase();
  const adminName = str(fd, "adminName").slice(0, 120);
  if (!name) return { status: "error", message: "Firma adı gerekli." };
  if (!SLUG.test(slug)) return { status: "error", message: "Kısa ad küçük harf, rakam ve tire olmalı (ör. moda-tekstil)." };
  if (await db().query.tenants.findFirst({ where: eq(tenants.slug, slug), columns: { id: true } })) return { status: "error", message: "Bu kısa ad kullanılıyor." };
  if (email && !EMAIL_RE.test(email)) return { status: "error", message: "Yönetici e-postası geçersiz." };
  if (email && (await db().query.users.findFirst({ where: eq(users.email, email), columns: { id: true } }))) return { status: "error", message: "Bu e-posta başka bir kullanıcıda kayıtlı." };

  const [t] = await db()
    .insert(tenants)
    .values({
      name,
      slug,
      plan: str(fd, "plan") || "pilot",
      pilotEndsAt: fromInputDate(str(fd, "pilotEndsAt")),
      monthlyAiBudgetUsd: parseAmount(str(fd, "budget")),
    })
    .returning({ id: tenants.id });
  let secret: string | undefined;
  if (email) {
    const u = await createUserWithPassword({ tenantId: t!.id, email, name: adminName || email, role: "tenant_admin" });
    secret = u.password;
  }
  await audit({ tenantId: t!.id, actorId: admin.id, action: "admin.tenant_create", entityType: "tenant", entityId: t!.id, data: { name, slug, adminEmail: email || null } });
  revalidatePath("/yonetim/firmalar");
  return { status: "ok", message: email ? `${name} oluşturuldu. Firma yöneticisinin (${email}) parolası aşağıda; bir kez gösterilir.` : `${name} oluşturuldu.`, secret };
}

export async function updateTenantAction(id: string, _: FormResult, fd: FormData): Promise<FormResult> {
  const admin = await requirePermission("admin.access");
  if (!isUuid(id)) return { status: "error", message: "Geçersiz firma" };
  const before = await db().query.tenants.findFirst({ where: eq(tenants.id, id) });
  if (!before) return { status: "error", message: "Firma bulunamadı" };
  const isActive = fd.get("isActive") === "on";
  const budgetRaw = str(fd, "budget");
  const patch = {
    name: str(fd, "name").slice(0, 160) || before.name,
    plan: str(fd, "plan") || before.plan,
    isActive,
    pilotEndsAt: fromInputDate(str(fd, "pilotEndsAt")),
    monthlyAiBudgetUsd: budgetRaw ? parseAmount(budgetRaw) : null,
  };
  await db().update(tenants).set(patch).where(eq(tenants.id, id));
  // Pasif firmanın kullanıcıları hemen çıkarılır
  if (!isActive && before.isActive) {
    await db().execute(sql`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE tenant_id = ${id})`);
  }
  // Limit artırıldıysa bekleyen mailler hemen işlensin
  if (patch.monthlyAiBudgetUsd !== before.monthlyAiBudgetUsd) await triggerAiScan();
  await audit({
    tenantId: id,
    actorId: admin.id,
    action: "admin.tenant_update",
    entityType: "tenant",
    entityId: id,
    data: { plan: patch.plan, isActive, budget: patch.monthlyAiBudgetUsd, pilotEndsAt: patch.pilotEndsAt?.toISOString() ?? null, note: optStr(fd, "note") },
  });
  revalidatePath("/yonetim/firmalar");
  return { status: "ok", message: "Kaydedildi." };
}

/** Firmayı ve TÜM verisini kalıcı siler (sözleşme bitişi / KVKK silme talebi). */
export async function deleteTenantAction(id: string, _: FormResult, fd: FormData): Promise<FormResult> {
  const admin = await requirePermission("admin.access");
  const t = isUuid(id) ? await db().query.tenants.findFirst({ where: eq(tenants.id, id) }) : null;
  if (!t) return { status: "error", message: "Firma bulunamadı" };
  if (str(fd, "confirm") !== t.slug) return { status: "error", message: `Silmek için kısa adı (${t.slug}) aynen yazın.` };
  await db().execute(sql`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE tenant_id = ${id})`);
  await db().delete(tenants).where(eq(tenants.id, id)); // kullanıcılar, kutular, mailler, kayıtlar cascade
  await audit({ tenantId: null, actorId: admin.id, action: "admin.tenant_delete", entityType: "tenant", entityId: id, data: { name: t.name, slug: t.slug } });
  revalidatePath("/yonetim/firmalar");
  return { status: "ok", message: `${t.name} ve tüm verisi silindi.` };
}

