"use server";

import { revalidatePath } from "next/cache";
import { CATEGORIES } from "@ai-panel/ai/categories";
import { and, eq, mailboxes, ne, sessions, sql, tenants, users, type AssignmentRule, type TenantSettings } from "@ai-panel/db";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { str } from "@/lib/ids";
import { enqueueDigestNow } from "@/lib/ops-queue";
import type { Role } from "@/lib/permissions";
import { validMember } from "@/lib/records";
import { requirePermission, requireTenant } from "@/lib/session";
import { createUserWithPassword, EMAIL_RE, resetUserPassword } from "@/lib/users";

export type FormResult = { status: "idle" } | { status: "ok"; message?: string; secret?: string } | { status: "error"; message: string };

const TENANT_ROLES: Role[] = ["tenant_admin", "sales", "support", "viewer"];

async function admin() {
  await requirePermission("settings.manage");
  return requireTenant();
}

/** tenants.settings'e kısmi yazar (diğer alanlar korunur). */
async function patchSettings(tenantId: string, patch: Partial<TenantSettings>) {
  await db()
    .update(tenants)
    .set({ settings: sql`${tenants.settings} || ${JSON.stringify(patch)}::jsonb` })
    .where(eq(tenants.id, tenantId));
}

const num = (fd: FormData, k: string) => {
  const n = Number(str(fd, k).replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
};

/* ------------------------------------------------------------- genel */

export async function saveGeneralAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const user = await admin();
  const time = (k: string, def: string) => (/^\d{2}:\d{2}$/.test(str(fd, k)) ? str(fd, k) : def);
  const days = fd
    .getAll("days")
    .map(Number)
    .filter((d) => d >= 1 && d <= 7);
  const patch: Partial<TenantSettings> = {
    replyThresholdHours: num(fd, "replyThresholdHours"),
    followUpDays: num(fd, "followUpDays"),
    workHours: { start: time("start", "09:00"), end: time("end", "18:00"), days: days.length ? days : [1, 2, 3, 4, 5] },
    confidenceThreshold: num(fd, "confidencePct") != null ? num(fd, "confidencePct")! / 100 : undefined,
    retentionMonths: num(fd, "retentionMonths"),
    digest: { enabled: fd.get("digestEnabled") === "on", hour: num(fd, "digestHour") },
    urgentAlerts: fd.get("urgentAlerts") === "on",
    unansweredAlerts: fd.get("unansweredAlerts") === "on",
  };
  await patchSettings(user.tenantId, JSON.parse(JSON.stringify(patch)));
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "settings.update", entityType: "tenant", entityId: user.tenantId, data: patch as Record<string, unknown> });
  revalidatePath("/ayarlar", "layout");
  revalidatePath("/bugun");
  return { status: "ok", message: "Kaydedildi." };
}

export async function sendDigestNowAction(_: FormResult): Promise<FormResult> {
  const user = await admin();
  const ok = await enqueueDigestNow(user.tenantId);
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "digest.send_now", entityType: "tenant", entityId: user.tenantId });
  return ok ? { status: "ok", message: "Özet hazırlanıyor; 1–2 dakika içinde Bugün ekranında ve mail kutunuzda olur." } : { status: "error", message: "Kuyruğa ulaşılamadı (Redis)." };
}

/* -------------------------------------------------------- kategoriler */

export async function saveCategoriesAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const user = await admin();
  const disabled = CATEGORIES.filter((c) => c !== "other" && fd.get(`on.${c}`) !== "on");
  const labels: Record<string, string> = {};
  for (const c of CATEGORIES) {
    const v = str(fd, `label.${c}`).slice(0, 40);
    if (v) labels[c] = v;
  }
  await patchSettings(user.tenantId, { disabledCategories: disabled, categoryLabels: labels });
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "settings.categories", entityType: "tenant", entityId: user.tenantId, data: { disabled, labels } });
  revalidatePath("/", "layout");
  return { status: "ok", message: "Kaydedildi." };
}

/* ---------------------------------------------------- atama kuralları */

export async function saveRulesAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const user = await admin();
  const cats = fd.getAll("rule.category").map(String);
  const boxes = fd.getAll("rule.mailboxId").map(String);
  const people = fd.getAll("rule.userId").map(String);
  const ownBoxes = new Set((await db().select({ id: mailboxes.id }).from(mailboxes).where(eq(mailboxes.tenantId, user.tenantId))).map((b) => b.id));
  const rules: AssignmentRule[] = [];
  for (let i = 0; i < people.length; i++) {
    const userId = await validMember(user.tenantId, people[i]);
    if (!userId) continue;
    const category = (CATEGORIES as readonly string[]).includes(cats[i] ?? "") ? cats[i]! : null;
    const mailboxId = boxes[i] && ownBoxes.has(boxes[i]!) ? boxes[i]! : null;
    rules.push({ category, mailboxId, userId });
  }
  await patchSettings(user.tenantId, { assignmentRules: rules.slice(0, 50) });
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "settings.assignment_rules", entityType: "tenant", entityId: user.tenantId, data: { count: rules.length } });
  revalidatePath("/ayarlar/atama");
  return { status: "ok", message: `${rules.length} kural kaydedildi.` };
}

/* -------------------------------------------------------- kullanıcılar */

async function ownUser(tenantId: string, id: string) {
  if (!id) return null;
  return db().query.users.findFirst({ where: and(eq(users.id, id), eq(users.tenantId, tenantId)) });
}

async function otherActiveAdmins(tenantId: string, exceptId: string) {
  const [r] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.role, "tenant_admin"), eq(users.isActive, true), ne(users.id, exceptId)));
  return r?.n ?? 0;
}

export async function createUserAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const user = await admin();
  const email = str(fd, "email").toLowerCase();
  const name = str(fd, "name").slice(0, 120);
  const role = str(fd, "role") as Role;
  if (!EMAIL_RE.test(email)) return { status: "error", message: "Geçerli bir e-posta girin." };
  if (!name) return { status: "error", message: "Ad gerekli." };
  if (!TENANT_ROLES.includes(role)) return { status: "error", message: "Geçersiz rol." };
  const ex = await db().query.users.findFirst({ where: eq(users.email, email), columns: { id: true } });
  if (ex) return { status: "error", message: "Bu e-posta ile kayıtlı bir kullanıcı zaten var." };
  const created = await createUserWithPassword({ tenantId: user.tenantId, email, name, role });
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "user.create", entityType: "user", entityId: created.id, data: { email, role } });
  revalidatePath("/ayarlar/kullanicilar");
  return { status: "ok", message: `${name} eklendi. Giriş parolası aşağıda; bir daha gösterilmeyecek, kişiye güvenli bir kanaldan iletin.`, secret: created.password };
}

export async function updateUserAction(id: string, _: FormResult, fd: FormData): Promise<FormResult> {
  const user = await admin();
  const target = await ownUser(user.tenantId, id);
  if (!target) return { status: "error", message: "Kullanıcı bulunamadı." };
  const role = str(fd, "role") as Role;
  const isActive = fd.get("isActive") === "on";
  if (!TENANT_ROLES.includes(role)) return { status: "error", message: "Geçersiz rol." };
  const losesAdmin = target.role === "tenant_admin" && (role !== "tenant_admin" || !isActive);
  if (losesAdmin && (await otherActiveAdmins(user.tenantId, target.id)) === 0) {
    return { status: "error", message: "Firmada en az bir aktif yönetici kalmalı." };
  }
  await db()
    .update(users)
    .set({ role, isActive, name: str(fd, "name").slice(0, 120) || target.name, receiveDigest: fd.get("receiveDigest") === "on", receiveAlerts: fd.get("receiveAlerts") === "on" })
    .where(eq(users.id, target.id));
  if (!isActive) await db().delete(sessions).where(eq(sessions.userId, target.id));
  await audit({
    tenantId: user.tenantId,
    actorId: user.id,
    action: target.role !== role ? "user.role_change" : !isActive && target.isActive ? "user.deactivate" : "user.update",
    entityType: "user",
    entityId: target.id,
    data: { roleFrom: target.role, roleTo: role, isActive },
  });
  revalidatePath("/ayarlar/kullanicilar");
  return { status: "ok", message: "Kaydedildi." };
}

export async function resetPasswordAction(id: string, _: FormResult): Promise<FormResult> {
  const user = await admin();
  const target = await ownUser(user.tenantId, id);
  if (!target) return { status: "error", message: "Kullanıcı bulunamadı." };
  const password = await resetUserPassword(target.id);
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "user.reset_password", entityType: "user", entityId: target.id });
  return { status: "ok", message: "Yeni parola (bir kez gösterilir). Kullanıcının açık oturumları kapatıldı.", secret: password };
}

export async function saveMyPrefsAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireTenant();
  await db()
    .update(users)
    .set({ receiveDigest: fd.get("receiveDigest") === "on", receiveAlerts: fd.get("receiveAlerts") === "on" })
    .where(eq(users.id, user.id));
  revalidatePath("/hesabim");
  return { status: "ok", message: "Kaydedildi." };
}

