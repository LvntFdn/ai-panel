import { ActionForm, Field } from "@/components/action-form";
import { PageHeader, Section } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { inputClass } from "@/components/ui/button";
import { requirePermission, requireTenant } from "@/lib/session";
import { getSettings } from "@/lib/tenant";
import { workerStatus } from "@/lib/worker-status";
import { saveGeneralAction, sendDigestNowAction } from "../actions";

export const metadata = { title: "Mesai ve bildirimler · Ayarlar" };

const DAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

export default async function GeneralSettingsPage() {
  await requirePermission("settings.manage");
  const user = await requireTenant();
  const [s, status] = await Promise.all([getSettings(user.tenantId), workerStatus()]);

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Mesai, eşikler ve bildirimler" back={{ href: "/ayarlar", label: "Ayarlar" }} />
      <ActionForm action={saveGeneralAction} className="space-y-6">
        <Section title="Yanıt ve takip">
          <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
            <Field label="Yanıtsız uyarısı (saat)" hint="Müşteri maili bu süre yanıtsız kalınca uyarı verilir.">
              <input name="replyThresholdHours" type="number" min={1} max={336} defaultValue={s.replyThresholdHours} className={inputClass} />
            </Field>
            <Field label="Teklif takibi (gün)" hint="Teklif gönderildikten sonra cevap gelmezse 'Takip et'.">
              <input name="followUpDays" type="number" min={1} max={60} defaultValue={s.followUpDays} className={inputClass} />
            </Field>
          </div>
        </Section>

        <Section title="Mesai">
          <div className="space-y-3 rounded-lg border p-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Başlangıç">
                <input name="start" type="time" defaultValue={s.workHours.start} className={inputClass} />
              </Field>
              <Field label="Bitiş">
                <input name="end" type="time" defaultValue={s.workHours.end} className={inputClass} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              {DAYS.map((d, i) => (
                <label key={d} className="flex items-center gap-1.5">
                  <input type="checkbox" name="days" value={i + 1} defaultChecked={s.workHours.days.includes(i + 1)} />
                  {d}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Yanıtsız uyarıları sadece mesai içinde gönderilir; sabah özeti sadece iş günlerinde.</p>
          </div>
        </Section>

        <Section title="Bildirimler">
          <div className="space-y-3 rounded-lg border p-4 text-sm">
            <div className="flex flex-wrap items-end gap-4">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="digestEnabled" defaultChecked={s.digest.enabled} />
                Sabah özet maili
              </label>
              <Field label="Saat">
                <select name="digestHour" defaultValue={s.digest.hour} className={inputClass}>
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, "0")}:00
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="urgentAlerts" defaultChecked={s.urgentAlerts} />
              Acil mail gelince hemen uyar
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="unansweredAlerts" defaultChecked={s.unansweredAlerts} />
              Eşiği aşan yanıtsız konuşmalar için uyar
            </label>
            <p className="text-xs text-muted-foreground">
              Kim alacağı: Ayarlar → Kullanıcılar'daki tercihler. Mailler kutu erişimine göre süzülür.
              {status && !status.smtp && " Not: sunucuda SMTP tanımlı değil; bildirim mailleri şu an gönderilmiyor."}
            </p>
          </div>
        </Section>

        <Section title="AI ve veri">
          <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
            <Field label="AI güven eşiği (%)" hint="Bunun altındaki sınıflandırmalar onay kuyruğuna düşer.">
              <input name="confidencePct" type="number" min={0} max={100} defaultValue={Math.round(s.confidenceThreshold * 100)} className={inputClass} />
            </Field>
            <Field label="Mail gövdesi saklama (ay)" hint="Süresi dolan maillerin metni silinir; kimden/konu/tarih kalır.">
              <input name="retentionMonths" type="number" min={1} max={120} defaultValue={s.retentionMonths} className={inputClass} />
            </Field>
          </div>
        </Section>
        <SubmitButton>Kaydet</SubmitButton>
      </ActionForm>

      <ActionForm action={sendDigestNowAction} className="rounded-lg border p-4">
        <p className="text-sm">Sabah özetini şimdi üretip gönder (deneme için).</p>
        <SubmitButton variant="secondary" size="sm" pendingText="Kuyruğa alınıyor…">
          Özeti şimdi gönder
        </SubmitButton>
      </ActionForm>
    </div>
  );
}
