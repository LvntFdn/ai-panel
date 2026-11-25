import Link from "next/link";
import { pendingReviewCount } from "@ai-panel/db/insights";
import { NavLinks, type NavLinkItem } from "@/components/nav-links";
import { SignOutButton } from "@/components/sign-out-button";
import { db } from "@/lib/db";
import { accessibleMailboxIds } from "@/lib/mailbox-access";
import { NAV } from "@/lib/nav";
import { can, ROLE_LABELS } from "@/lib/permissions";
import { requireTenant } from "@/lib/session";
import { getTenant } from "@/lib/tenant";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireTenant();
  const [tenant, boxes] = await Promise.all([getTenant(user.tenantId), accessibleMailboxIds(user)]);
  const reviews = can(user.role, "review.act")
    ? await pendingReviewCount(db(), { tenantId: user.tenantId, mailboxIds: user.role === "tenant_admin" ? null : boxes })
    : 0;

  const items: NavLinkItem[] = NAV.filter((n) => can(user.role, n.permission)).map(({ slug, title, icon: Icon }) => ({
    href: `/${slug}`,
    title,
    icon: <Icon className="size-4" />,
    badge: slug === "onay" ? reviews : undefined,
  }));

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <aside className="hidden w-60 shrink-0 flex-col border-r bg-muted/40 md:flex">
        <div className="px-5 py-4">
          <div className="text-sm font-semibold">AI Operasyon Paneli</div>
          <div className="truncate text-xs text-muted-foreground">{tenant.name}</div>
        </div>
        <nav className="flex flex-col gap-0.5 px-2">
          <NavLinks items={items} />
        </nav>
        <div className="mt-auto border-t px-5 py-4 text-sm">
          <Link href="/hesabim" className="font-medium hover:underline">
            {user.name}
          </Link>
          <div className="text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</div>
          <SignOutButton className="mt-3" />
        </div>
      </aside>
      <header className="border-b bg-muted/40 md:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <div>
            <div className="text-sm font-semibold">AI Operasyon Paneli</div>
            <div className="text-xs text-muted-foreground">{tenant.name}</div>
          </div>
          <div className="text-right text-xs">
            <Link href="/hesabim" className="font-medium">
              {user.name}
            </Link>
            <SignOutButton className="block" />
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2">
          <NavLinks items={items} mobile />
        </nav>
      </header>
      <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
