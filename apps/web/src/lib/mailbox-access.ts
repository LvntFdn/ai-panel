import "server-only";
import { and, eq, mailboxAccess, mailboxes } from "@ai-panel/db";
import { db } from "./db";
import type { CurrentUser } from "./session";

/**
 * Kullanıcının maillerini görebileceği kutular. Firma yöneticisi firmanın
 * tüm kutularını görür; diğer roller sadece kendilerine açılan kutuları.
 * Mail içeren HER sorgu bu listeyle süzülmelidir.
 */
export async function accessibleMailboxIds(user: CurrentUser & { tenantId: string }): Promise<string[]> {
  if (user.role === "tenant_admin") {
    const rows = await db().select({ id: mailboxes.id }).from(mailboxes).where(eq(mailboxes.tenantId, user.tenantId));
    return rows.map((r) => r.id);
  }
  const rows = await db()
    .select({ id: mailboxAccess.mailboxId })
    .from(mailboxAccess)
    .where(and(eq(mailboxAccess.tenantId, user.tenantId), eq(mailboxAccess.userId, user.id)));
  return rows.map((r) => r.id);
}
