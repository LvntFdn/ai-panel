import { Activity, Building2, Gauge, Inbox, Server } from "lucide-react";
import { NavLinks, type NavLinkItem } from "@/components/nav-links";
import { SignOutButton } from "@/components/sign-out-button";
import { requirePermission } from "@/lib/session";

/** Yönetim paneli (sadece süper admin; firmalar erişemez). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePermission("admin.access");
  const items: NavLinkItem[] = [
    { href: "/yonetim/durum", title: "Genel durum", icon: <Gauge className="size-4" /> },
    { href: "/yonetim/firmalar", title: "Firmalar", icon: <Building2 className="size-4" /> },
    { href: "/yonetim/kutular", title: "Posta kutuları", icon: <Inbox className="size-4" /> },
    { href: "/yonetim/kullanim", title: "Kullanım ve maliyet", icon: <Activity className="size-4" /> },
    { href: "/yonetim/sistem", title: "Sistem", icon: <Server className="size-4" /> },
  ];
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <aside className="flex shrink-0 flex-col border-b bg-muted/40 md:w-56 md:border-r md:border-b-0">
        <div className="px-5 py-4">
          <div className="text-sm font-semibold">Yönetim paneli</div>
          <div className="text-xs text-muted-foreground">Süper admin</div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:gap-0.5">
          <NavLinks items={items} />
        </nav>
        <div className="mt-auto hidden border-t px-5 py-4 text-sm md:block">
          <div className="font-medium">{user.name}</div>
          <SignOutButton className="mt-2" />
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
