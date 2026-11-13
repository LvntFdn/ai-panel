import Link from "next/link";
import { requirePermission } from "@/lib/session";

const ITEMS = [
  { href: "/ayarlar/posta-kutulari", title: "Posta kutuları", desc: "IMAP kutularını ekleyin, senkron durumunu izleyin, kimin hangi kutuyu göreceğini seçin.", ready: true },
  { href: "#", title: "Kullanıcılar", desc: "Çalışan ekleme, rol atama.", ready: false },
  { href: "#", title: "Kategoriler", desc: "AI'ın kullanacağı mail sınıfları.", ready: false },
  { href: "#", title: "Atama kuralları", desc: "Gelen maili otomatik olarak kime atanacağı.", ready: false },
  { href: "#", title: "Mesai ve yanıt eşikleri", desc: "\"Yanıtsız\" uyarısının ne zaman verileceği.", ready: false },
  { href: "#", title: "Bildirimler", desc: "Sabah özet maili ve acil uyarılar.", ready: false },
];

export default async function SettingsPage() {
  await requirePermission("settings.manage");
  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-semibold tracking-tight">Ayarlar</h1>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {ITEMS.map((i) =>
          i.ready ? (
            <Link key={i.title} href={i.href} className="rounded-lg border p-5 hover:bg-accent">
              <div className="font-medium">{i.title}</div>
              <p className="mt-1 text-sm text-muted-foreground">{i.desc}</p>
            </Link>
          ) : (
            <div key={i.title} className="rounded-lg border border-dashed p-5 opacity-60">
              <div className="font-medium">
                {i.title} <span className="text-xs font-normal">· yakında</span>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{i.desc}</p>
            </div>
          ),
        )}
      </div>
    </div>
  );
}
