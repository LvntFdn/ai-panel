import Link from "next/link";
import { requirePermission } from "@/lib/session";

const ITEMS = [
  { href: "/ayarlar/posta-kutulari", title: "Posta kutuları", desc: "IMAP kutularını ekleyin, senkron durumunu izleyin, kimin hangi kutuyu göreceğini seçin." },
  { href: "/ayarlar/kullanicilar", title: "Kullanıcılar", desc: "Çalışan ekleme, rol atama, parola sıfırlama, bildirim tercihleri." },
  { href: "/ayarlar/genel", title: "Mesai, eşikler ve bildirimler", desc: "Yanıtsız uyarısı, teklif takibi, sabah özeti saati, AI güven eşiği, saklama süresi." },
  { href: "/ayarlar/kategoriler", title: "Kategoriler", desc: "AI'ın kullandığı mail sınıflarını firmanıza göre adlandırın ya da kapatın." },
  { href: "/ayarlar/atama", title: "Atama kuralları", desc: "Gelen konuşmanın kategori ve kutuya göre kime otomatik atanacağı." },
  { href: "/ayarlar/ai", title: "AI kullanımı", desc: "Bu ayki işlenen mail, maliyet ve aylık limit." },
  { href: "/ayarlar/kayitlar", title: "İşlem kayıtları", desc: "Kim, ne zaman, ne yaptı (audit log)." },
];

export default async function SettingsPage() {
  await requirePermission("settings.manage");
  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-semibold tracking-tight">Ayarlar</h1>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {ITEMS.map((i) => (
          <Link key={i.title} href={i.href} className="rounded-lg border p-5 hover:bg-accent">
            <div className="font-medium">{i.title}</div>
            <p className="mt-1 text-sm text-muted-foreground">{i.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
