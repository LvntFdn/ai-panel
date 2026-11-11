import {
  BarChart3,
  CheckSquare,
  Inbox,
  KanbanSquare,
  ListChecks,
  Settings,
  Sun,
  Users,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { slug: string; title: string; icon: LucideIcon; description: string };

export const NAV: NavItem[] = [
  { slug: "bugun", title: "Bugün", icon: Sun, description: "AI günlük özet, acil işler, 24 saat yanıtsızlar, bugünkü teklifler, geciken görevler." },
  { slug: "gelen-kutusu", title: "Gelen kutusu", icon: Inbox, description: "Tüm kutular tek listede; AI etiketleri, atanan kişi, yanıt durumu." },
  { slug: "onay", title: "Onay kuyruğu", icon: CheckSquare, description: "AI önerilerini onayla, düzelt ya da reddet." },
  { slug: "musteriler", title: "Müşteriler", icon: Users, description: "Firma ve kişi kartları, yazışma geçmişi." },
  { slug: "firsatlar", title: "Satış fırsatları", icon: KanbanSquare, description: "Yeni talep → Teklif hazırlanıyor → Teklif gönderildi → Görüşme → Kazanıldı/Kaybedildi." },
  { slug: "gorevler", title: "Görevler", icon: ListChecks, description: "Atanan, geciken ve tamamlanan görevler." },
  { slug: "raporlar", title: "Raporlar", icon: BarChart3, description: "İlk yanıt süresi, kategori dağılımı, yanıtsızlar, teklif→satış dönüşümü, çalışan yükü." },
  { slug: "ayarlar", title: "Ayarlar", icon: Settings, description: "Kutular, kullanıcılar, kategoriler, atama kuralları, eşikler, bildirimler." },
];
