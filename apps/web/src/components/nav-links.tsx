"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type NavLinkItem = { href: string; title: string; icon: React.ReactNode; badge?: number };

export function NavLinks({ items, mobile }: { items: NavLinkItem[]; mobile?: boolean }) {
  const path = usePathname();
  return (
    <>
      {items.map((i) => {
        const active = path === i.href || path.startsWith(`${i.href}/`);
        return (
          <Link
            key={i.href}
            href={i.href}
            className={cn(
              "flex items-center gap-2 rounded-md text-sm",
              mobile ? "shrink-0 px-3 py-1.5" : "px-3 py-2",
              active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
            )}
          >
            {i.icon}
            <span>{i.title}</span>
            {!!i.badge && (
              <span className="ml-auto rounded-full bg-primary px-1.5 text-[11px] font-medium leading-5 text-primary-foreground">{i.badge > 99 ? "99+" : i.badge}</span>
            )}
          </Link>
        );
      })}
    </>
  );
}
