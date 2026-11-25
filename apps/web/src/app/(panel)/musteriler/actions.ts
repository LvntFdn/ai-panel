"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, companies, contacts, eq, sql, threads } from "@ai-panel/db";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { isUuid, optStr, str } from "@/lib/ids";
import { requirePermission, requireTenant } from "@/lib/session";

async function editor() {
  await requirePermission("customers.edit");
  return requireTenant();
}

function normDomain(v: string | null): string | null {
  if (!v) return null;
  const d = v.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0]!.replace(/^.*@/, "");
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) ? d : null;
}

export type FormResult = { status: "idle" } | { status: "ok"; message?: string } | { status: "error"; message: string };

export async function createCompanyAction(_: FormResult, fd: FormData): Promise<FormResult> {
  const user = await editor();
  const name = str(fd, "name").slice(0, 160);
  if (!name) return { status: "error", message: "Firma adı gerekli." };
  const domain = normDomain(optStr(fd, "domain"));
  if (domain) {
    const ex = await db().query.companies.findFirst({ where: and(eq(companies.tenantId, user.tenantId), eq(companies.domain, domain)), columns: { id: true } });
    if (ex) return { status: "error", message: "Bu alan adıyla kayıtlı bir firma zaten var." };
  }
  const [c] = await db()
    .insert(companies)
    .values({ tenantId: user.tenantId, name, domain, phone: optStr(fd, "phone", 40), notes: optStr(fd, "notes", 4000), source: "manual" })
    .returning({ id: companies.id });
  // Bu alan adından gelen eşleşmemiş konuşmaları firmaya bağla
  if (domain) {
    await db().execute(sql`
      UPDATE threads SET company_id = ${c!.id}
      WHERE tenant_id = ${user.tenantId} AND company_id IS NULL
        AND id IN (SELECT thread_id FROM messages WHERE tenant_id = ${user.tenantId} AND direction = 'inbound' AND split_part(from_address, '@', 2) = ${domain})`);
  }
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "company.create", entityType: "company", entityId: c!.id, data: { name, domain } });
  revalidatePath("/musteriler");
  redirect(`/musteriler/${c!.id}`);
}

export async function updateCompanyAction(id: string, _: FormResult, fd: FormData): Promise<FormResult> {
  const user = await editor();
  if (!isUuid(id)) return { status: "error", message: "Geçersiz kayıt" };
  const name = str(fd, "name").slice(0, 160);
  if (!name) return { status: "error", message: "Firma adı gerekli." };
  const domain = normDomain(optStr(fd, "domain"));
  if (domain) {
    const ex = await db().query.companies.findFirst({ where: and(eq(companies.tenantId, user.tenantId), eq(companies.domain, domain)), columns: { id: true } });
    if (ex && ex.id !== id) return { status: "error", message: "Bu alan adı başka bir firmada kayıtlı." };
  }
  const r = await db()
    .update(companies)
    .set({ name, domain, phone: optStr(fd, "phone", 40), notes: optStr(fd, "notes", 4000) })
    .where(and(eq(companies.id, id), eq(companies.tenantId, user.tenantId)))
    .returning({ id: companies.id });
  if (!r.length) return { status: "error", message: "Firma bulunamadı." };
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "company.update", entityType: "company", entityId: id });
  revalidatePath(`/musteriler/${id}`);
  return { status: "ok", message: "Kaydedildi." };
}

export async function deleteCompanyAction(id: string) {
  const user = await editor();
  await requirePermission("settings.manage");
  await db().delete(companies).where(and(eq(companies.id, id), eq(companies.tenantId, user.tenantId)));
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "company.delete", entityType: "company", entityId: id });
  revalidatePath("/musteriler");
  redirect("/musteriler");
}

export async function saveContactAction(id: string | null, _: FormResult, fd: FormData): Promise<FormResult> {
  const user = await editor();
  const email = str(fd, "email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { status: "error", message: "Geçerli bir e-posta girin." };
  let companyId = str(fd, "companyId") || null;
  if (companyId) {
    const c = isUuid(companyId) ? await db().query.companies.findFirst({ where: and(eq(companies.id, companyId), eq(companies.tenantId, user.tenantId)), columns: { id: true } }) : null;
    companyId = c?.id ?? null;
  }
  const ex = await db().query.contacts.findFirst({ where: and(eq(contacts.tenantId, user.tenantId), eq(contacts.email, email)), columns: { id: true } });
  if (ex && ex.id !== id) return { status: "error", message: "Bu e-posta başka bir kişide kayıtlı." };
  const values = { name: optStr(fd, "name", 120), email, phone: optStr(fd, "phone", 40), notes: optStr(fd, "notes", 4000), companyId };

  let contactId = id;
  if (id) {
    const r = await db().update(contacts).set(values).where(and(eq(contacts.id, id), eq(contacts.tenantId, user.tenantId))).returning({ id: contacts.id });
    if (!r.length) return { status: "error", message: "Kişi bulunamadı." };
  } else {
    const [c] = await db().insert(contacts).values({ tenantId: user.tenantId, ...values, source: "manual" }).returning({ id: contacts.id });
    contactId = c!.id;
  }
  // Bu adresten gelen eşleşmemiş konuşmaları kişiye bağla
  await db().execute(sql`
    UPDATE threads SET contact_id = ${contactId}, company_id = coalesce(company_id, ${companyId}::uuid)
    WHERE tenant_id = ${user.tenantId} AND contact_id IS NULL
      AND id IN (SELECT thread_id FROM messages WHERE tenant_id = ${user.tenantId} AND from_address = ${email})`);
  await audit({ tenantId: user.tenantId, actorId: user.id, action: id ? "contact.update" : "contact.create", entityType: "contact", entityId: contactId!, data: { email } });
  revalidatePath("/musteriler");
  if (companyId) revalidatePath(`/musteriler/${companyId}`);
  if (!id) redirect(`/musteriler/kisi/${contactId}`);
  revalidatePath(`/musteriler/kisi/${id}`);
  return { status: "ok", message: "Kaydedildi." };
}

export async function deleteContactAction(id: string) {
  const user = await editor();
  await requirePermission("settings.manage");
  await db().update(threads).set({ contactId: null }).where(and(eq(threads.tenantId, user.tenantId), eq(threads.contactId, id)));
  await db().delete(contacts).where(and(eq(contacts.id, id), eq(contacts.tenantId, user.tenantId)));
  await audit({ tenantId: user.tenantId, actorId: user.id, action: "contact.delete", entityType: "contact", entityId: id });
  revalidatePath("/musteriler");
  redirect("/musteriler?tur=kisi");
}
