import "server-only";
import { cache } from "react";
import { categoryLabel as baseLabel } from "@ai-panel/ai/categories";
import { eq, resolveTenantSettings, tenants, type ResolvedTenantSettings } from "@ai-panel/db";
import { db } from "./db";

export const getTenant = cache(async (tenantId: string) => {
  const t = await db().query.tenants.findFirst({ where: eq(tenants.id, tenantId) });
  if (!t) throw new Error("Firma bulunamadı");
  return { ...t, resolved: resolveTenantSettings(t.settings) };
});

export async function getSettings(tenantId: string): Promise<ResolvedTenantSettings> {
  return (await getTenant(tenantId)).resolved;
}

/** Firmanın özel kategori adlarıyla etiket üretici. */
export async function labeler(tenantId: string) {
  const s = await getSettings(tenantId);
  return (c: string | null | undefined) => baseLabel(c, s.categoryLabels);
}
