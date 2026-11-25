import Link from "next/link";
import { and, asc, companies, contacts, eq, ilike, or, sql } from "@ai-panel/db";
import { ActionForm, Field } from "@/components/action-form";
import { Empty, PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { inputClass } from "@/components/ui/button";
import { db } from "@/lib/db";
import { relativeTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/session";
import { cn } from "@/lib/utils";
import { createCompanyAction, saveContactAction } from "./actions";

export const metadata = { title: "Müşteriler · AI Operasyon Paneli" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ tur?: string; q?: string }> }) {
  await requirePermission("customers.view");
  const user = await requireTenant();
  const sp = await searchParams;
  const people = sp.tur === "kisi";
  const q = sp.q?.trim().slice(0, 100);
  const t = user.tenantId;
  const canEdit = can(user.role, "customers.edit");

  const tabs = (
    <div className="flex gap-1 text-sm">
      <Link href="/musteriler" className={cn("rounded-md px-3 py-1.5", !people ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
        Firmalar
      </Link>
      <Link href="/musteriler?tur=kisi" className={cn("rounded-md px-3 py-1.5", people ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
        Kişiler
      </Link>
    </div>
  );
  const search = (
    <form action="/musteriler" className="flex gap-2">
      {people && <input type="hidden" name="tur" value="kisi" />}
      <input name="q" defaultValue={q} placeholder={people ? "Ad ya da e-posta" : "Firma adı ya da alan adı"} className={cn(inputClass, "w-60")} />
    </form>
  );

  if (people) {
    const rows = await db()
      .select({
        c: contacts,
        companyName: companies.name,
        threads: sql<number>`(select count(*)::int from threads th where th.contact_id = "contacts"."id")`,
        last: sql<Date | null>`(select max(th.last_message_at) from threads th where th.contact_id = "contacts"."id")`,
      })
      .from(contacts)
      .leftJoin(companies, eq(companies.id, contacts.companyId))
      .where(and(eq(contacts.tenantId, t), q ? or(ilike(contacts.name, `%${q}%`), ilike(contacts.email, `%${q}%`)) : undefined))
      .orderBy(sql`(select max(th.last_message_at) from threads th where th.contact_id = "contacts"."id") desc nulls last`, asc(contacts.name))
      .limit(200);
    const companyOptions = canEdit ? await db().select({ id: companies.id, name: companies.name }).from(companies).where(eq(companies.tenantId, t)).orderBy(asc(companies.name)) : [];
    return (
      <div className="max-w-5xl space-y-4">
        <PageHeader title="Müşteriler" description={`${rows.length} kişi${rows.length === 200 ? " (ilk 200)" : ""}`}>
          {tabs}
          {search}
        </PageHeader>
        {canEdit && (
          <details className="rounded-lg border p-4">
            <summary className="cursor-pointer text-sm font-medium">+ Kişi ekle</summary>
            <ActionForm action={saveContactAction.bind(null, null)} className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Ad soyad">
                <input name="name" className={inputClass} />
              </Field>
              <Field label="E-posta">
                <input name="email" type="email" required className={inputClass} />
              </Field>
              <Field label="Telefon">
                <input name="phone" className={inputClass} />
              </Field>
              <Field label="Firma">
                <select name="companyId" className={inputClass} defaultValue="">
                  <option value="">—</option>
                  {companyOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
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
        {rows.length ? (
          <ul className="divide-y rounded-lg border">
            {rows.map(({ c, companyName, threads: n, last }) => (
              <li key={c.id}>
                <Link href={`/musteriler/kisi/${c.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-3 hover:bg-accent/60">
                  <span className="font-medium">{c.name || c.email}</span>
                  <span className="text-sm text-muted-foreground">{c.email}</span>
                  {companyName && <Badge>{companyName}</Badge>}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {n} konuşma{last ? ` · ${relativeTime(new Date(last))}` : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>{q ? "Aramaya uyan kişi yok." : "Henüz kişi yok. Onay kuyruğundaki öneriler onaylandıkça burası dolar."}</Empty>
        )}
      </div>
    );
  }

  const rows = await db()
    .select({
      c: companies,
      contactCount: sql<number>`(select count(*)::int from contacts k where k.company_id = "companies"."id")`,
      openOpps: sql<number>`(select count(*)::int from opportunities o where o.company_id = "companies"."id" and o.stage not in ('won','lost'))`,
      last: sql<Date | null>`(select max(th.last_message_at) from threads th where th.company_id = "companies"."id")`,
    })
    .from(companies)
    .where(and(eq(companies.tenantId, t), q ? or(ilike(companies.name, `%${q}%`), ilike(companies.domain, `%${q}%`)) : undefined))
    .orderBy(sql`(select max(th.last_message_at) from threads th where th.company_id = "companies"."id") desc nulls last`, asc(companies.name))
    .limit(200);

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Müşteriler" description={`${rows.length} firma${rows.length === 200 ? " (ilk 200)" : ""}`}>
        {tabs}
        {search}
      </PageHeader>
      {canEdit && (
        <details className="rounded-lg border p-4">
          <summary className="cursor-pointer text-sm font-medium">+ Firma ekle</summary>
          <ActionForm action={createCompanyAction} className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Firma adı">
              <input name="name" required className={inputClass} />
            </Field>
            <Field label="Alan adı" hint="Bu alan adından gelen mailler firmaya otomatik bağlanır.">
              <input name="domain" placeholder="firma.com.tr" className={inputClass} />
            </Field>
            <Field label="Telefon">
              <input name="phone" className={inputClass} />
            </Field>
            <Field label="Not">
              <input name="notes" className={inputClass} />
            </Field>
            <div className="sm:col-span-2">
              <SubmitButton>Kaydet</SubmitButton>
            </div>
          </ActionForm>
        </details>
      )}
      {rows.length ? (
        <ul className="divide-y rounded-lg border">
          {rows.map(({ c, contactCount, openOpps, last }) => (
            <li key={c.id}>
              <Link href={`/musteriler/${c.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-3 hover:bg-accent/60">
                <span className="font-medium">{c.name}</span>
                {c.domain && <span className="text-sm text-muted-foreground">{c.domain}</span>}
                {openOpps > 0 && <Badge tone="success">{openOpps} açık fırsat</Badge>}
                {c.source === "ai" && <Badge>AI</Badge>}
                <span className="ml-auto text-xs text-muted-foreground">
                  {contactCount} kişi{last ? ` · son yazışma ${relativeTime(new Date(last))}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>{q ? "Aramaya uyan firma yok." : "Henüz firma yok. Onay kuyruğundaki öneriler onaylandıkça burası dolar."}</Empty>
      )}
    </div>
  );
}
