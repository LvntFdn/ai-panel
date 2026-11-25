import { CATEGORIES, CATEGORY_LABELS } from "@ai-panel/ai/categories";
import { ActionForm } from "@/components/action-form";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { inputClass } from "@/components/ui/button";
import { requirePermission, requireTenant } from "@/lib/session";
import { getSettings } from "@/lib/tenant";
import { saveCategoriesAction } from "../actions";

export const metadata = { title: "Kategoriler · Ayarlar" };

export default async function CategoriesPage() {
  await requirePermission("settings.manage");
  const user = await requireTenant();
  const s = await getSettings(user.tenantId);

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="Kategoriler"
        back={{ href: "/ayarlar", label: "Ayarlar" }}
        description="AI her maile bu sınıflardan birini verir. Adı firmanıza göre değiştirebilir, kullanmadığınız sınıfları kapatabilirsiniz (kapalı sınıflar filtrelerde görünmez ve öneri üretmez)."
      />
      <ActionForm action={saveCategoriesAction}>
        <div className="divide-y rounded-lg border">
          {CATEGORIES.map((c) => (
            <div key={c} className="grid grid-cols-[auto_1fr_1fr] items-center gap-3 px-4 py-2.5 text-sm">
              <input type="checkbox" name={`on.${c}`} defaultChecked={!s.disabledCategories.includes(c)} disabled={c === "other"} aria-label={`${CATEGORY_LABELS[c]} açık`} />
              <span>
                {CATEGORY_LABELS[c]} <span className="text-xs text-muted-foreground">({c})</span>
              </span>
              <input name={`label.${c}`} defaultValue={s.categoryLabels[c] ?? ""} placeholder="Özel ad (isteğe bağlı)" className={inputClass} />
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Yeni sınıf eklemek AI şablonunun değişmesini gerektirir; ihtiyaç olursa destek ekibine yazın.</p>
        <SubmitButton>Kaydet</SubmitButton>
      </ActionForm>
    </div>
  );
}
