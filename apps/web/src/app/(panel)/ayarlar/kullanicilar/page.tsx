import { asc, eq, mailboxAccess, sql, users } from "@ai-panel/db";
import { ActionForm, Field } from "@/components/action-form";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { inputClass } from "@/components/ui/button";
import { db } from "@/lib/db";
import { relativeTime } from "@/lib/format";
import { ROLE_LABELS, type Role } from "@/lib/permissions";
import { requirePermission, requireTenant } from "@/lib/session";
import { createUserAction, resetPasswordAction, updateUserAction } from "../actions";

export const metadata = { title: "Kullanıcılar · Ayarlar" };

const ROLES: { value: Role; desc: string }[] = [
  { value: "tenant_admin", desc: "Her şey; tüm kutuları görür" },
  { value: "sales", desc: "Gelen kutusu, onay, müşteri, fırsat, görev" },
  { value: "support", desc: "Gelen kutusu, onay, müşteri, görev; fırsatları sadece görür" },
  { value: "viewer", desc: "Bugün ve raporlar, salt okuma" },
];

export default async function UsersPage() {
  await requirePermission("settings.manage");
  const me = await requireTenant();
  const rows = await db()
    .select({
      u: users,
      boxes: sql<number>`(select count(*)::int from mailbox_access a where a.user_id = "users"."id")`,
      lastSeen: sql<Date | null>`(select max(s.updated_at) from sessions s where s.user_id = "users"."id")`,
    })
    .from(users)
    .where(eq(users.tenantId, me.tenantId))
    .orderBy(asc(users.name));

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="Kullanıcılar" back={{ href: "/ayarlar", label: "Ayarlar" }} description="Kayıt kapalıdır; çalışanları buradan eklersiniz. Kimin hangi kutuyu göreceği Posta kutuları → Erişim'den seçilir." />

      <details className="rounded-lg border p-4" open={rows.length <= 1}>
        <summary className="cursor-pointer text-sm font-medium">+ Kullanıcı ekle</summary>
        <ActionForm action={createUserAction} className="mt-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Ad soyad">
              <input name="name" required className={inputClass} />
            </Field>
            <Field label="E-posta">
              <input name="email" type="email" required className={inputClass} />
            </Field>
            <Field label="Rol">
              <select name="role" defaultValue="sales" className={inputClass}>
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {ROLE_LABELS[r.value]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <ul className="text-xs text-muted-foreground">
            {ROLES.map((r) => (
              <li key={r.value}>
                <b>{ROLE_LABELS[r.value]}:</b> {r.desc}
              </li>
            ))}
          </ul>
          <SubmitButton>Ekle ve parola üret</SubmitButton>
        </ActionForm>
      </details>

      <div className="space-y-3">
        {rows.map(({ u, boxes, lastSeen }) => (
          <div key={u.id} className="rounded-lg border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{u.name}</span>
              <span className="text-sm text-muted-foreground">{u.email}</span>
              <Badge tone={u.role === "tenant_admin" ? "info" : "neutral"}>{ROLE_LABELS[u.role as Role]}</Badge>
              {!u.isActive && <Badge tone="danger">Pasif</Badge>}
              {u.id === me.id && <Badge>Siz</Badge>}
              <span className="ml-auto text-xs text-muted-foreground">
                {u.role === "tenant_admin" ? "tüm kutular" : `${boxes} kutu`} · son giriş {lastSeen ? relativeTime(new Date(lastSeen)) : "hiç"}
              </span>
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-sm text-muted-foreground">Düzenle</summary>
              <div className="mt-3 grid gap-4 md:grid-cols-[1fr_auto]">
                <ActionForm action={updateUserAction.bind(null, u.id)}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Ad">
                      <input name="name" defaultValue={u.name} className={inputClass} />
                    </Field>
                    <Field label="Rol">
                      <select name="role" defaultValue={u.role} className={inputClass}>
                        {ROLES.map((r) => (
                          <option key={r.value} value={r.value}>
                            {ROLE_LABELS[r.value]}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="flex flex-wrap gap-4 text-sm">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="isActive" defaultChecked={u.isActive} /> Aktif
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="receiveDigest" defaultChecked={u.receiveDigest} /> Sabah özeti
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="receiveAlerts" defaultChecked={u.receiveAlerts} /> Acil/yanıtsız uyarıları
                    </label>
                  </div>
                  <SubmitButton size="sm">Kaydet</SubmitButton>
                </ActionForm>
                <ActionForm action={resetPasswordAction.bind(null, u.id)} className="md:w-64">
                  <p className="text-xs text-muted-foreground">Yeni parola üretir ve kişinin tüm oturumlarını kapatır.</p>
                  <SubmitButton size="sm" variant="secondary" pendingText="Üretiliyor…">
                    Parolayı sıfırla
                  </SubmitButton>
                </ActionForm>
              </div>
            </details>
          </div>
        ))}
      </div>
    </div>
  );
}
