import "server-only";
import { and, eq, threads, users } from "@ai-panel/db";
import { db } from "./db";
import { accessibleMailboxIds } from "./mailbox-access";
import type { CurrentUser } from "./session";

type TenantUser = CurrentUser & { tenantId: string };

/** Kullanıcının erişebildiği konuşma; değilse null (varlığı da sızmasın). */
export async function threadForUser(user: TenantUser, threadId: string) {
  const t = await db().query.threads.findFirst({ where: and(eq(threads.id, threadId), eq(threads.tenantId, user.tenantId)) });
  if (!t) return null;
  if (!(await accessibleMailboxIds(user)).includes(t.mailboxId)) return null;
  return t;
}

/** Firmadaki aktif kullanıcılar (atama listeleri için). */
export async function tenantMembers(tenantId: string) {
  return db()
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(and(eq(users.tenantId, tenantId), eq(users.isActive, true)))
    .orderBy(users.name);
}

/** Verilen kullanıcı aynı firmada ve aktif mi? (formdan gelen id'yi doğrulamak için) */
export async function validMember(tenantId: string, userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null;
  const u = await db().query.users.findFirst({ where: and(eq(users.id, userId), eq(users.tenantId, tenantId), eq(users.isActive, true)), columns: { id: true } });
  return u?.id ?? null;
}
