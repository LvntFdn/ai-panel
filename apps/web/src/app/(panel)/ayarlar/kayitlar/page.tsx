import Link from "next/link";
import { and, auditLog, desc, eq, ilike, users } from "@ai-panel/db";
import { Empty, PageHeader } from "@/components/page-header";
import { inputClass } from "@/components/ui/button";
import { db } from "@/lib/db";
import { dateTime } from "@/lib/format";
import { requirePermission, requireTenant } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata = { title: "İşlem kayıtları · Ayarlar" };

const PAGE = 100;

/** Eylem kodlarının Türkçe karşılıkları (bilinmeyenler kod olarak görünür). */
const ACTIONS: Record<string, string> = {
  "auth.sign_in": "Giriş yaptı",
  "mailbox.create": "Posta kutusu ekledi",
  "mailbox.delete": "Posta kutusu sildi",
  "mailbox.update_password": "Kutu parolasını güncelledi",
  "mailbox.pause": "Kutuyu duraklattı",
  "mailbox.resume": "Kutuyu devam ettirdi",
  "mailbox.set_access": "Kutu erişimini değiştirdi",
  "review.approve": "Öneriyi onayladı",
  "review.correct": "Öneriyi düzelterek onayladı",
  "review.reject": "Öneriyi reddetti",
  "thread.assign": "Konuşma atadı",
  "thread.close": "Konuşmayı kapattı",
  "thread.reopen": "Konuşmayı yeniden açtı",
  "thread.mark_answered": "Yanıtlandı işaretledi",
  "ai.correct_category": "AI kategorisini düzeltti",
  "task.create": "Görev ekledi",
  "task.done": "Görevi tamamladı",
  "task.open": "Görevi yeniden açtı",
  "task.cancelled": "Görevi iptal etti",
  "task.update": "Görevi güncelledi",
  "opportunity.create": "Fırsat ekledi",
  "opportunity.update": "Fırsatı güncelledi",
  "opportunity.stage": "Fırsat aşamasını değiştirdi",
  "opportunity.auto_stage": "Fırsat aşaması otomatik değişti",
  "opportunity.delete": "Fırsatı sildi",
  "company.create": "Firma ekledi",
  "company.update": "Firmayı güncelledi",
  "company.delete": "Firmayı sildi",
  "contact.create": "Kişi ekledi",
  "contact.update": "Kişiyi güncelledi",
  "contact.delete": "Kişiyi sildi",
  "user.create": "Kullanıcı ekledi",
  "user.create_cli": "Kullanıcı eklendi (komut)",
  "user.update": "Kullanıcıyı güncelledi",
  "user.role_change": "Kullanıcı rolünü değiştirdi",
  "user.deactivate": "Kullanıcıyı pasifleştirdi",
  "user.reset_password": "Parola sıfırladı",
  "user.reset_password_cli": "Parola sıfırlandı (komut)",
  "settings.update": "Ayarları değiştirdi",
  "settings.categories": "Kategorileri değiştirdi",
  "settings.assignment_rules": "Atama kurallarını değiştirdi",
  "digest.send_now": "Sabah özetini elle gönderdi",
  "retention.purge_bodies": "Saklama süresi dolan mail gövdeleri silindi",
  "admin.tenant_update": "Yönetim: firma ayarı değişti",
};

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string; sayfa?: string }> }) {
  await requirePermission("settings.manage");
  const user = await requireTenant();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.sayfa) || 1);
  const q = sp.q?.trim().slice(0, 60);

  const rows = await db()
    .select({ a: auditLog, actor: users.name })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorId))
    .where(and(eq(auditLog.tenantId, user.tenantId), q ? ilike(auditLog.action, `${q}%`) : undefined))
    .orderBy(desc(auditLog.createdAt))
    .limit(PAGE + 1)
    .offset((page - 1) * PAGE);
  const hasNext = rows.length > PAGE;
  const prefixes = ["review", "thread", "opportunity", "task", "user", "mailbox", "settings", "auth"];

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="İşlem kayıtları" back={{ href: "/ayarlar", label: "Ayarlar" }} description="Paneldeki tüm değişiklikler ve girişler. Kayıtlar silinemez.">
        <form action="/ayarlar/kayitlar">
          <input name="q" defaultValue={q} placeholder="Eylem kodu (ör. review)" className={cn(inputClass, "w-56")} />
        </form>
      </PageHeader>
      <div className="flex flex-wrap gap-1 text-xs">
        <Link href="/ayarlar/kayitlar" className={cn("rounded-md px-2.5 py-1.5", !q ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
          Tümü
        </Link>
        {prefixes.map((p) => (
          <Link key={p} href={`/ayarlar/kayitlar?q=${p}`} className={cn("rounded-md px-2.5 py-1.5", q === p ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")}>
            {p}
          </Link>
        ))}
      </div>
      {rows.length ? (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-4 py-2 font-normal">Zaman</th>
                <th className="font-normal">Kim</th>
                <th className="font-normal">Ne yaptı</th>
                <th className="font-normal">Ayrıntı</th>
                <th className="pr-4 font-normal">IP</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, PAGE).map(({ a, actor }) => (
                <tr key={a.id} className="border-b align-top last:border-0">
                  <td className="whitespace-nowrap px-4 py-2 text-xs text-muted-foreground">{dateTime(a.createdAt)}</td>
                  <td className="whitespace-nowrap">{actor ?? "Sistem"}</td>
                  <td>
                    {ACTIONS[a.action] ?? a.action} <span className="text-xs text-muted-foreground">({a.action})</span>
                  </td>
                  <td className="max-w-xs truncate text-xs text-muted-foreground" title={JSON.stringify(a.data)}>
                    {Object.keys(a.data).length ? JSON.stringify(a.data) : ""}
                  </td>
                  <td className="pr-4 text-xs text-muted-foreground">{a.ipAddress ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>Kayıt yok.</Empty>
      )}
      {(page > 1 || hasNext) && (
        <div className="flex justify-between text-sm">
          {page > 1 ? <Link href={`/ayarlar/kayitlar?${new URLSearchParams({ ...(q ? { q } : {}), sayfa: String(page - 1) })}`} className="underline">← Yeni</Link> : <span />}
          {hasNext && <Link href={`/ayarlar/kayitlar?${new URLSearchParams({ ...(q ? { q } : {}), sayfa: String(page + 1) })}`} className="underline">Eski →</Link>}
        </div>
      )}
    </div>
  );
}
