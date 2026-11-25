import { aiResults, and, dailySummaries, eq, sql, tenants, type Db } from "@ai-panel/db";

/** Ayın başı (UTC). Faturalama Anthropic tarafında UTC aylıktır. */
export function monthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Firmanın bu ayki AI harcaması (USD): sınıflandırma + günlük özetler. */
export async function monthlySpendUsd(db: Db, tenantId: string, now = new Date()): Promise<number> {
  const since = monthStart(now).toISOString();
  const [a] = await db
    .select({ s: sql<string>`coalesce(sum(${aiResults.costUsd}), 0)` })
    .from(aiResults)
    .where(and(eq(aiResults.tenantId, tenantId), sql`${aiResults.createdAt} >= ${since}::timestamptz`));
  const [d] = await db
    .select({ s: sql<string>`coalesce(sum(${dailySummaries.costUsd}), 0)` })
    .from(dailySummaries)
    .where(and(eq(dailySummaries.tenantId, tenantId), sql`${dailySummaries.createdAt} >= ${since}::timestamptz`));
  return Number(a?.s ?? 0) + Number(d?.s ?? 0);
}

export type BudgetState = { limitUsd: number | null; spentUsd: number; exceeded: boolean };

export async function budgetState(db: Db, tenantId: string): Promise<BudgetState> {
  const t = await db.query.tenants.findFirst({ where: eq(tenants.id, tenantId), columns: { monthlyAiBudgetUsd: true } });
  const limitUsd = t?.monthlyAiBudgetUsd != null ? Number(t.monthlyAiBudgetUsd) : null;
  const spentUsd = await monthlySpendUsd(db, tenantId);
  return { limitUsd, spentUsd, exceeded: limitUsd != null && spentUsd >= limitUsd };
}
