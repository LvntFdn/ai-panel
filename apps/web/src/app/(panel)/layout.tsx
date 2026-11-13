import Link from "next/link";
import { NAV } from "@/lib/nav";
import { can, ROLE_LABELS } from "@/lib/permissions";
import { requireTenant } from "@/lib/session";
import { SignOutButton } from "@/components/sign-out-button";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireTenant();
  const items = NAV.filter((n) => can(user.role, n.permission));

  return (
    <div className="flex min-h-dvh">
      <aside className="hidden w-60 shrink-0 flex-col border-r bg-muted/40 md:flex">
        <div className="px-5 py-4 text-sm font-semibold">AI Operasyon Paneli</div>
        <nav className="flex flex-col gap-0.5 px-2">
          {items.map(({ slug, title, icon: Icon }) => (
            <Link
              key={slug}
              href={`/${slug}`}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <Icon className="size-4" />
              {title}
            </Link>
          ))}
        </nav>
        <div className="mt-auto border-t px-5 py-4 text-sm">
          <div className="font-medium">{user.name}</div>
          <div className="text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</div>
          <SignOutButton className="mt-3" />
        </div>
      </aside>
      <main className="flex-1 p-6 md:p-8">{children}</main>
    </div>
  );
}
