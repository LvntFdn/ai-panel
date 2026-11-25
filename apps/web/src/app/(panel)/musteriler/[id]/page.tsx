import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, companies, contacts, eq } from "@ai-panel/db";
import { ActionForm, Field } from "@/components/action-form";
import { PageHeader, Section } from "@/components/page-header";
import { ConfirmSubmit, SubmitButton } from "@/components/submit-button";
import { inputClass } from "@/components/ui/button";
import { db } from "@/lib/db";
import { isUuid } from "@/lib/ids";
import { can } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/session";
import { deleteCompanyAction, saveContactAction, updateCompanyAction } from "../actions";
import { CustomerActivity } from "../activity";

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("customers.view");
  const user = await requireTenant();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const company = await db().query.companies.findFirst({ where: and(eq(companies.id, id), eq(companies.tenantId, user.tenantId)) });
  if (!company) notFound();
  const people = await db().select().from(contacts).where(and(eq(contacts.tenantId, user.tenantId), eq(contacts.companyId, id))).orderBy(asc(contacts.name));
  const canEdit = can(user.role, "customers.edit");

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title={company.name} description={[company.domain, company.phone].filter(Boolean).join(" · ") || undefined} back={{ href: "/musteriler", label: "Müşteriler" }} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Kişiler">
          <div className="space-y-3 rounded-lg border p-4">
            {people.length ? (
              <ul className="space-y-1 text-sm">
                {people.map((p) => (
                  <li key={p.id}>
                    <Link href={`/musteriler/kisi/${p.id}`} className="hover:underline">
                      {p.name || p.email}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      · {p.email}
                      {p.phone ? ` · ${p.phone}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Kişi yok.</p>
            )}
            {canEdit && (
              <details>
                <summary className="cursor-pointer text-sm text-muted-foreground">+ Kişi ekle</summary>
                <ActionForm action={saveContactAction.bind(null, null)} className="mt-2 grid gap-2 sm:grid-cols-3">
                  <input type="hidden" name="companyId" value={company.id} />
                  <input name="name" placeholder="Ad soyad" className={inputClass} />
                  <input name="email" type="email" required placeholder="E-posta" className={inputClass} />
                  <input name="phone" placeholder="Telefon" className={inputClass} />
                  <div className="sm:col-span-3">
                    <SubmitButton size="sm">Ekle</SubmitButton>
                  </div>
                </ActionForm>
              </details>
            )}
          </div>
        </Section>
        <Section title="Firma bilgileri">
          {canEdit ? (
            <ActionForm action={updateCompanyAction.bind(null, company.id)} className="rounded-lg border p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Ad">
                  <input name="name" defaultValue={company.name} required className={inputClass} />
                </Field>
                <Field label="Alan adı">
                  <input name="domain" defaultValue={company.domain ?? ""} className={inputClass} />
                </Field>
                <Field label="Telefon">
                  <input name="phone" defaultValue={company.phone ?? ""} className={inputClass} />
                </Field>
              </div>
              <Field label="Notlar">
                <textarea name="notes" defaultValue={company.notes ?? ""} rows={3} className={inputClass} />
              </Field>
              <SubmitButton size="sm">Kaydet</SubmitButton>
            </ActionForm>
          ) : (
            <div className="rounded-lg border p-4 text-sm whitespace-pre-line">{company.notes || "—"}</div>
          )}
        </Section>
      </div>

      <CustomerActivity user={user} by={{ companyId: company.id }} />

      {can(user.role, "settings.manage") && (
        <form action={deleteCompanyAction.bind(null, company.id)} className="border-t pt-4">
          <ConfirmSubmit variant="ghost" size="sm" message={`"${company.name}" silinsin mi? Kişiler, konuşmalar ve fırsatlar kalır; sadece firma bağlantısı kalkar.`}>
            Firmayı sil
          </ConfirmSubmit>
        </form>
      )}
    </div>
  );
}
