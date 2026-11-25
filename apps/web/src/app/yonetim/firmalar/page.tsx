import { asc, sql, tenants } from "@ai-panel/db";
import { ActionForm, Field } from "@/components/action-form";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { inputClass } from "@/components/ui/button";
import { db } from "@/lib/db";
import { dayDate, inputDate, usd } from "@/lib/format";
import { requirePermission } from "@/lib/session";
import { createTenantAction, deleteTenantAction, updateTenantAction } from "../actions";

export const metadata = { title: "Firmalar · Yönetim" };

const PLANS = [
  { value: "pilot", label: "Pilot" },
  { value: "ai_mail", label: "AI Mail" },
  { value: "ai_sales", label: "AI Sales" },
  { value: "ai_operations", label: "AI Operations" },
];

export default async function TenantsPage() {
  await requirePermission("admin.access");
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  const rows = await db()
    .select({
      t: tenants,
      users: sql<number>`(select count(*)::int from users u where u.tenant_id = "tenants"."id" and u.is_active)`,
      boxes: sql<number>`(select count(*)::int from mailboxes m where m.tenant_id = "tenants"."id")`,
      spent: sql<string>`((select coalesce(sum(cost_usd),0) from ai_results r where r.tenant_id = "tenants"."id" and r.created_at >= ${monthStart}::timestamptz) + (select coalesce(sum(cost_usd),0) from daily_summaries d where d.tenant_id = "tenants"."id" and d.created_at >= ${monthStart}::timestamptz))::text`,
    })
    .from(tenants)
    .orderBy(asc(tenants.name));
  const now = new Date();

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Firmalar" description="Paket, pilot bitişi ve aylık AI limiti. Abonelik/fatura MVP'de elle yürütülür." />

      <details className="rounded-lg border p-4" open={rows.length === 0}>
        <summary className="cursor-pointer text-sm font-medium">+ Firma ekle</summary>
        <ActionForm action={createTenantAction} className="mt-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Firma adı">
              <input name="name" required className={inputClass} />
            </Field>
            <Field label="Kısa ad" hint="küçük harf, rakam, tire">
              <input name="slug" required pattern="[a-z0-9-]+" className={inputClass} />
            </Field>
            <Field label="Paket">
              <select name="plan" defaultValue="pilot" className={inputClass}>
                {PLANS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Pilot bitişi">
              <input name="pilotEndsAt" type="date" className={inputClass} />
            </Field>
            <Field label="Aylık AI limiti ($)" hint="boş = limitsiz">
              <input name="budget" inputMode="decimal" defaultValue="20" className={inputClass} />
            </Field>
            <div />
            <Field label="İlk yönetici adı">
              <input name="adminName" className={inputClass} />
            </Field>
            <Field label="İlk yönetici e-postası" hint="parola bir kez gösterilir">
              <input name="adminEmail" type="email" className={inputClass} />
            </Field>
          </div>
          <SubmitButton>Oluştur</SubmitButton>
        </ActionForm>
      </details>

      <div className="space-y-3">
        {rows.map(({ t, users, boxes, spent }) => {
          const budget = t.monthlyAiBudgetUsd != null ? Number(t.monthlyAiBudgetUsd) : null;
          const pilotOver = t.pilotEndsAt && t.pilotEndsAt < now;
          return (
            <div key={t.id} className="rounded-lg border p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{t.name}</span>
                <span className="text-sm text-muted-foreground">{t.slug}</span>
                <Badge tone="info">{PLANS.find((p) => p.value === t.plan)?.label ?? t.plan}</Badge>
                {t.isActive ? <Badge tone="success">Aktif</Badge> : <Badge tone="danger">Pasif</Badge>}
                {t.pilotEndsAt && <Badge tone={pilotOver ? "warning" : "neutral"}>Pilot {pilotOver ? "bitti" : "bitiş"}: {dayDate(t.pilotEndsAt)}</Badge>}
                <span className="ml-auto text-xs text-muted-foreground">
                  {users} kullanıcı · {boxes} kutu · bu ay {usd(Number(spent))}
                  {budget != null ? ` / ${usd(budget)}` : ""}
                </span>
              </div>
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-muted-foreground">Düzenle</summary>
                <div className="mt-3 grid gap-4 md:grid-cols-[1fr_260px]">
                  <ActionForm action={updateTenantAction.bind(null, t.id)}>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Ad">
                        <input name="name" defaultValue={t.name} className={inputClass} />
                      </Field>
                      <Field label="Paket">
                        <select name="plan" defaultValue={t.plan} className={inputClass}>
                          {PLANS.map((p) => (
                            <option key={p.value} value={p.value}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Pilot bitişi">
                        <input name="pilotEndsAt" type="date" defaultValue={inputDate(t.pilotEndsAt)} className={inputClass} />
                      </Field>
                      <Field label="Aylık AI limiti ($)" hint="boş = limitsiz">
                        <input name="budget" inputMode="decimal" defaultValue={t.monthlyAiBudgetUsd ?? ""} className={inputClass} />
                      </Field>
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="isActive" defaultChecked={t.isActive} /> Aktif (pasif firmada giriş, senkron ve AI durur)
                    </label>
                    <SubmitButton size="sm">Kaydet</SubmitButton>
                  </ActionForm>
                  <ActionForm action={deleteTenantAction.bind(null, t.id)} className="rounded-md border border-red-200 p-3 dark:border-red-900">
                    <p className="text-xs text-muted-foreground">
                      Firmayı ve <b>tüm verisini</b> (kullanıcılar, kutular, mailler, kayıtlar) kalıcı siler. Geri alınamaz; yedekten dönülebilir.
                    </p>
                    <input name="confirm" placeholder={`Onay için: ${t.slug}`} className={inputClass} />
                    <SubmitButton size="sm" variant="danger" pendingText="Siliniyor…">
                      Kalıcı sil
                    </SubmitButton>
                  </ActionForm>
                </div>
              </details>
            </div>
          );
        })}
      </div>
    </div>
  );
}
