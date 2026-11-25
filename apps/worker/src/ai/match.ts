import { and, companies, contacts, eq, inArray, opportunities, sql, type Db } from "@ai-panel/db";
import { isGenericDomain, type SenderMatch } from "@ai-panel/ai";

export type MatchResult = SenderMatch;

export function emailDomain(addr: string): string | null {
  const d = addr.toLowerCase().split("@")[1]?.trim();
  if (!d || isGenericDomain(d)) return null;
  return d;
}

/**
 * Gönderen adresine göre kişi, yoksa alan adına göre firma bulur. Kayıt
 * OLUŞTURMAZ; sadece var olanları eşleştirir (yeni kayıt onay kuyruğundan geçer).
 */
export async function matchSender(db: Db, tenantId: string, email: string): Promise<MatchResult> {
  const addr = email.toLowerCase();
  const domain = emailDomain(addr);
  const contact = await db.query.contacts.findFirst({
    where: and(eq(contacts.tenantId, tenantId), eq(contacts.email, addr)),
    columns: { id: true, companyId: true },
  });
  let companyId = contact?.companyId ?? null;
  if (!companyId && domain) {
    const c = await db.query.companies.findFirst({
      where: and(eq(companies.tenantId, tenantId), eq(companies.domain, domain)),
      columns: { id: true },
    });
    companyId = c?.id ?? null;
  }

  let openOpportunityId: string | null = null;
  const owners = [contact?.id ? sql`${opportunities.contactId} = ${contact.id}` : null, companyId ? sql`${opportunities.companyId} = ${companyId}` : null].filter(
    (x): x is NonNullable<typeof x> => x !== null,
  );
  if (owners.length) {
    const [opp] = await db
      .select({ id: opportunities.id })
      .from(opportunities)
      .where(
        and(
          eq(opportunities.tenantId, tenantId),
          inArray(opportunities.stage, ["new", "preparing_quote", "quote_sent", "negotiation"]),
          sql`(${sql.join(owners, sql` OR `)})`,
        ),
      )
      .orderBy(sql`coalesce(${opportunities.lastActivityAt}, ${opportunities.createdAt}) desc`)
      .limit(1);
    openOpportunityId = opp?.id ?? null;
  }

  return { contactId: contact?.id ?? null, companyId, openOpportunityId, domain };
}
