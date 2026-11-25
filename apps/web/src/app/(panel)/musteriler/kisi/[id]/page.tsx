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
import { deleteContactAction, saveContactAction } from "../../actions";
import { CustomerActivity } from "../../activity";

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("customers.view");
  const user = await requireTenant();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const contact = await db().query.contacts.findFirst({ where: and(eq(contacts.id, id), eq(contacts.tenantId, user.tenantId)) });
  if (!contact) notFound();
  const canEdit = can(user.role, "customers.edit");
  const [company, companyOptions] = await Promise.all([
    contact.companyId ? db().query.companies.findFirst({ where: eq(companies.id, contact.companyId), columns: { id: true, name: true } }) : null,
    canEdit ? db().select({ id: companies.id, name: companies.name }).from(companies).where(eq(companies.tenantId, user.tenantId)).orderBy(asc(companies.name)) : [],
  ]);

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title={contact.name || contact.email}
        description={
          <>
            {contact.email}
            {contact.phone ? ` · ${contact.phone}` : ""}
            {company && (
              <>
                {" · "}
                <Link href={`/musteriler/${company.id}`} className="underline">
                  {company.name}
                </Link>
              </>
            )}
          </>
        }
        back={{ href: "/musteriler?tur=kisi", label: "Kişiler" }}
      />

      {canEdit && (
        <Section title="Kişi bilgileri">
          <ActionForm action={saveContactAction.bind(null, contact.id)} className="rounded-lg border p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Ad soyad">
                <input name="name" defaultValue={contact.name ?? ""} className={inputClass} />
              </Field>
              <Field label="E-posta">
                <input name="email" type="email" defaultValue={contact.email} required className={inputClass} />
              </Field>
              <Field label="Telefon">
                <input name="phone" defaultValue={contact.phone ?? ""} className={inputClass} />
              </Field>
              <Field label="Firma">
                <select name="companyId" defaultValue={contact.companyId ?? ""} className={inputClass}>
                  <option value="">—</option>
                  {companyOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Notlar">
              <textarea name="notes" defaultValue={contact.notes ?? ""} rows={2} className={inputClass} />
            </Field>
            <SubmitButton size="sm">Kaydet</SubmitButton>
          </ActionForm>
        </Section>
      )}

      <CustomerActivity user={user} by={{ contactId: contact.id }} />

      {can(user.role, "settings.manage") && (
        <form action={deleteContactAction.bind(null, contact.id)} className="border-t pt-4">
          <ConfirmSubmit variant="ghost" size="sm" message={`"${contact.name || contact.email}" silinsin mi? Konuşmalar kalır.`}>
            Kişiyi sil
          </ConfirmSubmit>
        </form>
      )}
    </div>
  );
}
