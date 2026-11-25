import Link from "next/link";
import { and, asc, companies, desc, eq, inArray, opportunities, or, sql, threads, users } from "@ai-panel/db";
import { ActionForm, Field } from "@/components/action-form";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { inputClass } from "@/components/ui/button";
import { db } from "@/lib/db";
import { amount, relativeTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { tenantMembers } from "@/lib/records";
import { requirePermission, requireTenant } from "@/lib/session";
import { OPEN_STAGES } from "@/lib/stages";
import { getSettings } from "@/lib/tenant";
import { cn } from "@/lib/utils";
import { createOpportunityAction } from "./actions";
import { Board, type Card } from "./board";

export const metadata = { title: "Satış fırsatları · AI Operasyon Paneli" };

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<{ sahip?: string }> }) {
  await requirePermission("opportunities.view");
  const user = await requireTenant();
  const sp = await searchParams;
  const mine = sp.sahip === "ben";
  const t = user.tenantId;
  const s = await getSettings(t);
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();

  const rows = await db()
    .select({ o: opportunities, company: companies.name, owner: users.name, lastDirection: threads.lastDirection })
    .from(opportunities)
    .leftJoin(companies, eq(companies.id, opportunities.companyId))
    .leftJoin(users, eq(users.id, opportunities.ownerId))
    .leftJoin(threads, eq(threads.id, opportunities.threadId))
    .where(
      and(
        eq(opportunities.tenantId, t),
        or(inArray(opportunities.stage, [...OPEN_STAGES]), sql`${opportunities.updatedAt} >= ${since}::timestamptz`),
        mine ? eq(opportunities.ownerId, user.id) : undefined,
      ),
    )
    .orderBy(desc(sql`coalesce(${opportunities.lastActivityAt}, ${opportunities.createdAt})`))
    .limit(500);

  const followCutoff = Date.now() - s.followUpDays * 86_400_000;
  const cards: Card[] = rows.map(({ o, company, owner, lastDirection }) => {
    const last = o.lastActivityAt ?? o.updatedAt;
    return {
      id: o.id,
      title: o.title,
      stage: o.stage,
      amount: o.amount != null ? Number(o.amount) : null,
      amountText: amount(o.amount, o.currency),
      company,
      owner,
      lastActivity: relativeTime(last),
      followUp: o.stage === "quote_sent" && last.getTime() < followCutoff && lastDirection !== "inbound",
      source: o.source,
    };
  });

  const open = cards.filter((c) => OPEN_STAGES.includes(c.stage));
  const pipeline = open.reduce((a, c) => a + (c.amount ?? 0), 0);
  const editable = can(user.role, "opportunities.edit");
  const [members, companyOptions] = editable
    ? await Promise.all([tenantMembers(t), db().select({ id: companies.id, name: companies.name }).from(companies).where(eq(companies.tenantId, t)).orderBy(asc(companies.name))])
    : [[], []];

  return (
    <div className="space-y-4">
      <PageHeader title="Satış fırsatları" description={`${open.length} açık fırsat · ${amount(pipeline)} · kazanılan/kaybedilenler son 60 gün`}>
        <div className="flex gap-1 text-sm">
          <Link href="/firsatlar" className={cn("rounded-md px-3 py-1.5", !mine ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
            Tümü
          </Link>
          <Link href="/firsatlar?sahip=ben" className={cn("rounded-md px-3 py-1.5", mine ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
            Benim
          </Link>
        </div>
      </PageHeader>

      {editable && (
        <details className="max-w-3xl rounded-lg border p-4">
          <summary className="cursor-pointer text-sm font-medium">+ Fırsat ekle</summary>
          <ActionForm action={createOpportunityAction} className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Başlık">
              <input name="title" required className={inputClass} placeholder="ör. Kurumsal Giyim — 800 polo" />
            </Field>
            <Field label="Tutar (₺)">
              <input name="amount" inputMode="decimal" className={inputClass} />
            </Field>
            <Field label="Firma">
              <select name="companyId" defaultValue="" className={inputClass}>
                <option value="">—</option>
                {companyOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Sorumlu">
              <select name="ownerId" defaultValue={user.id} className={inputClass}>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="sm:col-span-2">
              <SubmitButton>Kaydet</SubmitButton>
            </div>
          </ActionForm>
        </details>
      )}

      <Board cards={cards} editable={editable} />
    </div>
  );
}
