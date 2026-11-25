import "server-only";
import { headers } from "next/headers";
import { auditLog } from "@ai-panel/db";
import { db } from "./db";

/** Kullanıcı aksiyonlarını audit_log'a yazar (IP dahil). */
export async function audit(o: {
  tenantId: string | null;
  actorId: string;
  action: string;
  entityType?: string;
  entityId?: string;
  data?: Record<string, unknown>;
}) {
  const h = await headers();
  await db()
    .insert(auditLog)
    .values({
      tenantId: o.tenantId,
      actorId: o.actorId,
      action: o.action,
      entityType: o.entityType ?? null,
      entityId: o.entityId ?? null,
      data: o.data ?? {},
      ipAddress: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    });
}
