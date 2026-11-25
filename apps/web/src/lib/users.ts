import "server-only";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { accounts, and, eq, sessions, users } from "@ai-panel/db";
import { generatePassword } from "@ai-panel/db/secret";
import { db } from "./db";
import type { Role } from "./permissions";

/**
 * Kayıt kapalı: kullanıcıyı yönetici ekler. Rastgele parola üretilir ve
 * SADECE BİR KEZ gösterilir (sohbete/maile yazılmaz; yönetici kişiye iletir).
 */
export async function createUserWithPassword(o: { tenantId: string | null; email: string; name: string; role: Role }): Promise<{ id: string; password: string }> {
  const password = generatePassword();
  const hash = await hashPassword(password);
  const id = randomUUID();
  await db().transaction(async (tx) => {
    await tx.insert(users).values({ id, email: o.email, name: o.name, role: o.role, tenantId: o.tenantId, emailVerified: true });
    await tx.insert(accounts).values({ id: randomUUID(), userId: id, accountId: id, providerId: "credential", password: hash });
  });
  return { id, password };
}

/** Yeni parola üretir, tüm oturumları kapatır. */
export async function resetUserPassword(userId: string): Promise<string> {
  const password = generatePassword();
  const hash = await hashPassword(password);
  await db().transaction(async (tx) => {
    const r = await tx
      .update(accounts)
      .set({ password: hash })
      .where(and(eq(accounts.userId, userId), eq(accounts.providerId, "credential")))
      .returning({ id: accounts.id });
    if (!r.length) throw new Error("Kullanıcının e-posta/şifre hesabı yok");
    await tx.delete(sessions).where(eq(sessions.userId, userId));
  });
  return password;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
