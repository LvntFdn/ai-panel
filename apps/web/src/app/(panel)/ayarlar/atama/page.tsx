import { CATEGORIES } from "@ai-panel/ai/categories";
import { asc, eq, mailboxes } from "@ai-panel/db";
import { ActionForm } from "@/components/action-form";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { inputClass } from "@/components/ui/button";
import { db } from "@/lib/db";
import { tenantMembers } from "@/lib/records";
import { requirePermission, requireTenant } from "@/lib/session";
import { getSettings, labeler } from "@/lib/tenant";
import { saveRulesAction } from "../actions";

export const metadata = { title: "Atama kuralları · Ayarlar" };

export default async function RulesPage() {
  await requirePermission("settings.manage");
  const user = await requireTenant();
  const [s, label, members, boxes] = await Promise.all([
    getSettings(user.tenantId),
    labeler(user.tenantId),
    tenantMembers(user.tenantId),
    db().select({ id: mailboxes.id, email: mailboxes.email, displayName: mailboxes.displayName }).from(mailboxes).where(eq(mailboxes.tenantId, user.tenantId)).orderBy(asc(mailboxes.email)),
  ]);
  // Mevcut kurallar + 3 boş satır
  const rows = [...s.assignmentRules, ...Array.from({ length: 3 }, () => ({ category: null, mailboxId: null, userId: "" }))];

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="Atama kuralları"
        back={{ href: "/ayarlar", label: "Ayarlar" }}
        description="Atanmamış bir konuşmaya AI kategori verdiğinde, yukarıdan aşağı ilk uyan kural uygulanır. Müşterinin açık fırsatı varsa konuşma önce fırsat sorumlusuna atanır."
      />
      <ActionForm action={saveRulesAction}>
        <div className="divide-y rounded-lg border">
          <div className="grid grid-cols-3 gap-3 px-4 py-2 text-xs text-muted-foreground">
            <span>Kategori</span>
            <span>Posta kutusu</span>
            <span>Atanacak kişi</span>
          </div>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-3 gap-3 px-4 py-2.5">
              <select name="rule.category" defaultValue={r.category ?? ""} className={inputClass} aria-label="Kategori">
                <option value="">Her kategori</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {label(c)}
                  </option>
                ))}
              </select>
              <select name="rule.mailboxId" defaultValue={r.mailboxId ?? ""} className={inputClass} aria-label="Posta kutusu">
                <option value="">Her kutu</option>
                {boxes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.displayName || b.email}
                  </option>
                ))}
              </select>
              <select name="rule.userId" defaultValue={r.userId} className={inputClass} aria-label="Kişi">
                <option value="">— (kural yok)</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Bir kuralı silmek için kişiyi "— (kural yok)" yapıp kaydedin. Daha fazla satır için kaydedin; 3 boş satır yeniden eklenir.</p>
        <SubmitButton>Kaydet</SubmitButton>
      </ActionForm>
    </div>
  );
}
