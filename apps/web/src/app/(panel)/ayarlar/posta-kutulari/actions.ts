"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { and, auditLog, eq, inArray, mailboxAccess, mailboxes, users } from "@ai-panel/db";
import { encryptSecret } from "@ai-panel/db/secret";
import { testImapConnection, type FolderInfo, type ImapConfig } from "@ai-panel/mail";
import { db } from "@/lib/db";
import { enqueueSync } from "@/lib/queue";
import { requirePermission, requireTenant } from "@/lib/session";

const PATH = "/ayarlar/posta-kutulari";

async function admin() {
  await requirePermission("settings.manage");
  return requireTenant();
}

async function audit(tenantId: string, actorId: string, action: string, entityId: string, data: Record<string, unknown> = {}) {
  const h = await headers();
  await db()
    .insert(auditLog)
    .values({
      tenantId,
      actorId,
      action,
      entityType: "mailbox",
      entityId,
      data,
      ipAddress: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    });
}

/** Kullanıcının firmasına ait kutuyu getirir; değilse hata. */
async function ownMailbox(tenantId: string, id: string) {
  const mb = await db().query.mailboxes.findFirst({ where: and(eq(mailboxes.id, id), eq(mailboxes.tenantId, tenantId)) });
  if (!mb) throw new Error("Posta kutusu bulunamadı");
  return mb;
}

function str(fd: FormData, k: string) {
  return String(fd.get(k) ?? "").trim();
}

type ParsedForm = { cfg: ImapConfig; email: string; displayName: string | null } | { error: string };

function parseConnectionForm(fd: FormData): ParsedForm {
  const email = str(fd, "email").toLowerCase();
  const host = str(fd, "host").toLowerCase();
  const port = Number(str(fd, "port") || "993");
  const secure = fd.get("secure") === "on";
  const username = str(fd, "username") || email;
  const password = String(fd.get("password") ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Geçerli bir e-posta adresi girin." };
  if (!/^[a-z0-9.-]+$/.test(host)) return { error: "IMAP sunucusu geçersiz (ör. mail.firmaniz.com)." };
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { error: "Port 1–65535 arasında olmalı." };
  if (!password) return { error: "Parola gerekli." };
  return { cfg: { host, port, secure, username, password }, email, displayName: str(fd, "displayName") || null };
}

export type TestState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "ok"; inboxCount: number; folders: FolderInfo[]; sent: string | null };

export async function testConnectionAction(fd: FormData): Promise<TestState> {
  await admin();
  const parsed = parseConnectionForm(fd);
  if ("error" in parsed) return { status: "error", message: parsed.error };
  const r = await testImapConnection(parsed.cfg);
  if (!r.ok) return { status: "error", message: r.error };
  return { status: "ok", inboxCount: r.inboxCount, folders: r.folders, sent: r.sent };
}

export type SaveState = { status: "idle" } | { status: "error"; message: string } | { status: "ok" };

export async function createMailboxAction(fd: FormData): Promise<SaveState> {
  const user = await admin();
  const parsed = parseConnectionForm(fd);
  if ("error" in parsed) return { status: "error", message: parsed.error };

  // Kaydetmeden önce sunucu tarafında da doğrula (form değiştirilmiş olabilir)
  const r = await testImapConnection(parsed.cfg);
  if (!r.ok) return { status: "error", message: r.error };

  const sentFolder = str(fd, "sentFolder");
  if (sentFolder && !r.folders.some((f) => f.path === sentFolder)) return { status: "error", message: "Seçilen Gönderilmişler klasörü sunucuda yok." };

  const exists = await db().query.mailboxes.findFirst({
    where: and(eq(mailboxes.tenantId, user.tenantId), eq(mailboxes.email, parsed.email)),
  });
  if (exists) return { status: "error", message: "Bu e-posta adresi zaten ekli." };

  const [mb] = await db()
    .insert(mailboxes)
    .values({
      tenantId: user.tenantId,
      email: parsed.email,
      displayName: parsed.displayName,
      imapHost: parsed.cfg.host,
      imapPort: parsed.cfg.port,
      imapSecure: parsed.cfg.secure,
      username: parsed.cfg.username,
      secretEnc: encryptSecret(parsed.cfg.password),
      inboxFolder: r.inbox,
      sentFolder: sentFolder || null,
    })
    .returning({ id: mailboxes.id });

  await audit(user.tenantId, user.id, "mailbox.create", mb!.id, { email: parsed.email, host: parsed.cfg.host, sentFolder: sentFolder || null });
  await enqueueSync(mb!.id, "created");
  revalidatePath(PATH);
  return { status: "ok" };
}

export async function updatePasswordAction(id: string, fd: FormData): Promise<SaveState> {
  const user = await admin();
  const mb = await ownMailbox(user.tenantId, id);
  const password = String(fd.get("password") ?? "");
  if (!password) return { status: "error", message: "Yeni parolayı girin." };
  const r = await testImapConnection({ host: mb.imapHost, port: mb.imapPort, secure: mb.imapSecure, username: mb.username, password });
  if (!r.ok) return { status: "error", message: r.error };
  await db()
    .update(mailboxes)
    .set({ secretEnc: encryptSecret(password), status: "active", lastError: null, errorKind: null, consecutiveFailures: 0 })
    .where(eq(mailboxes.id, id));
  await audit(user.tenantId, user.id, "mailbox.update_password", id);
  await enqueueSync(id, "manual");
  revalidatePath(PATH);
  return { status: "ok" };
}

export async function setPausedAction(id: string, paused: boolean) {
  const user = await admin();
  await ownMailbox(user.tenantId, id);
  await db()
    .update(mailboxes)
    .set(paused ? { status: "paused" } : { status: "active", lastError: null, errorKind: null, consecutiveFailures: 0 })
    .where(eq(mailboxes.id, id));
  await audit(user.tenantId, user.id, paused ? "mailbox.pause" : "mailbox.resume", id);
  if (!paused) await enqueueSync(id, "manual");
  revalidatePath(PATH);
}

export async function syncNowAction(id: string) {
  const user = await admin();
  const mb = await ownMailbox(user.tenantId, id);
  if (mb.status === "paused") return;
  // Şifre hatasında da elle denemeye izin ver; kullanıcı düzelttiğini düşünüyor olabilir
  if (mb.status === "error") {
    await db().update(mailboxes).set({ status: "active", errorKind: null }).where(eq(mailboxes.id, id));
  }
  await enqueueSync(id, "manual");
  revalidatePath(PATH);
}

export async function deleteMailboxAction(id: string, fd: FormData): Promise<SaveState> {
  const user = await admin();
  const mb = await ownMailbox(user.tenantId, id);
  if (str(fd, "confirm").toLowerCase() !== mb.email) return { status: "error", message: "Silmek için kutunun e-posta adresini aynen yazın." };
  await db().delete(mailboxes).where(eq(mailboxes.id, id)); // zincirler ve mailler de silinir (cascade)
  await audit(user.tenantId, user.id, "mailbox.delete", id, { email: mb.email });
  revalidatePath(PATH);
  return { status: "ok" };
}

export async function setAccessAction(id: string, fd: FormData): Promise<SaveState> {
  const user = await admin();
  await ownMailbox(user.tenantId, id);
  const wanted = fd.getAll("userIds").map(String);
  // Sadece aynı firmanın kullanıcıları
  const valid = wanted.length
    ? (await db().select({ id: users.id }).from(users).where(and(eq(users.tenantId, user.tenantId), inArray(users.id, wanted)))).map((u) => u.id)
    : [];
  await db().transaction(async (tx) => {
    await tx.delete(mailboxAccess).where(eq(mailboxAccess.mailboxId, id));
    if (valid.length) await tx.insert(mailboxAccess).values(valid.map((userId) => ({ tenantId: user.tenantId, mailboxId: id, userId })));
  });
  await audit(user.tenantId, user.id, "mailbox.set_access", id, { userIds: valid });
  revalidatePath(PATH);
  return { status: "ok" };
}
